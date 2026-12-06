"""Find decision sites in an analysis script and build one-change variants.

Code only does syntax here: it locates places where an analysis choice is
written (or where a consequential default is silently used) and produces a
mechanical alternative for each. Whether an alternative is a *reasonable*
choice is not judged here; the re-run shows whether it changes conclusions,
and the reader (or a later model step) judges reasonableness.
"""

from __future__ import annotations

import ast
import copy
import re
from dataclasses import dataclass, field

# Calls whose formula string we parse.
MODEL_FUNCS = {"ols", "wls", "glm", "logit", "probit", "mixedlm", "poisson", "negativebinomial", "gee", "rlm", "quantreg"}
# .fit() receivers on which cov_type is accepted.
COVTYPE_FUNCS = {"ols", "OLS", "wls", "WLS", "logit", "Logit", "probit", "Probit", "glm", "GLM"}
# pandas calls whose list argument is grouping / ordering / reshaping keys, not an analysis variable set
RESHAPE_FUNCS = {"groupby", "agg", "aggregate", "sort_values", "set_index", "pivot", "pivot_table", "melt", "merge",
                 "concat", "drop_duplicates", "rename", "reindex", "reset_index", "value_counts", "describe",
                 "to_csv", "round", "drop", "astype", "unstack", "stack", "crosstab", "isin"}
MASK_METHODS = {"isin", "between", "notna", "notnull", "isna", "isnull"}

# Words that may show the choice was written down; used only to collect
# evidence lines from decision records, never to decide anything.
EVIDENCE_WORDS = {
    "row_filter": [],
    "list_drop": [],
    "formula_term": [],
    "formula_interaction": ["interaction", "交互"],
    "random_slope": ["random slope", "re_formula", "随机斜率"],
    "welch": ["Welch", "equal_var", "Student", "equal variance", "方差齐"],
    "cov_type": ["HC3", "HC1", "robust", "cov_type", "稳健", "cluster"],
    "reml": ["REML", "maximum likelihood", "ML"],
    "anova_type": ["Type I", "Type II", "Type III", "typ", "平方和"],
    "corr_method": ["Pearson", "Spearman"],
    "alternative": ["one-sided", "one-tailed", "two-sided", "单尾", "双尾"],
    "multitest": ["Holm", "Bonferroni", "FDR", "Benjamini", "multipletests", "校正"],
    "dropna": ["listwise", "complete case", "complete-case", "dropna", "missing", "缺失"],
    "fillna": ["impute", "fillna", "missing", "插补", "缺失"],
    "sd_cutoff": ["SD", "standard deviation", "outlier", "离群", "标准差"],
    "bool_swap": [],
    "any_all": [],
    "estimator": ["Firth", "penal", "ridge", "惩罚"],
    "joint_model": ["simultaneous", "separate model", "同时", "分别", "unique"],
    "alt": [],
}


@dataclass
class Edit:
    start: tuple[int, int]  # (lineno, col) 1-based line, 0-based col, as in ast
    end: tuple[int, int]
    text: str


@dataclass
class Variant:
    script: str
    site_id: str
    kind: str
    line: int
    snippet: str
    change: str  # human-readable description of the one change
    edits: list[Edit]
    evidence_terms: list[str] = field(default_factory=list)
    implicit_default: bool = False  # the original relied on an unwritten default
    diff: list[tuple[str, str]] = field(default_factory=list)  # (old, new) text, for proposed alternatives
    category: str = ""
    meta: dict = field(default_factory=dict)  # ledger link: {"ledger_id", "option"} (translate) or {"post_key", "alt"} (propose)


def _src(source: str, node: ast.AST) -> str:
    return ast.get_source_segment(source, node) or ast.unparse(node)


def _span(node: ast.AST) -> tuple[tuple[int, int], tuple[int, int]]:
    return (node.lineno, node.col_offset), (node.end_lineno, node.end_col_offset)


def _func_name(func: ast.AST) -> str:
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return ""


def _str_consts(node: ast.AST) -> list[str]:
    return [n.value for n in ast.walk(node) if isinstance(n, ast.Constant) and isinstance(n.value, str)]


def _is_mask(node: ast.AST) -> bool:
    if isinstance(node, (ast.Compare, ast.BoolOp)):
        return True
    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.BitAnd, ast.BitOr)):
        return True
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.Invert):
        return True
    if isinstance(node, ast.Call) and _func_name(node.func) in MASK_METHODS:
        return True
    return False


def _mask_signature(mask: ast.AST) -> tuple[str, str] | None:
    """(column, constant) for simple `X["col"] == const` masks, else None."""
    if isinstance(mask, ast.Compare) and len(mask.ops) == 1:
        left, right = mask.left, mask.comparators[0]
        if isinstance(left, ast.Subscript) and isinstance(left.slice, ast.Constant) and isinstance(right, ast.Constant):
            return str(left.slice.value), repr(right.value)
        if isinstance(left, ast.Attribute) and isinstance(right, ast.Constant):
            return left.attr, repr(right.value)
    if isinstance(mask, ast.Call) and _func_name(mask.func) == "isin" and isinstance(mask.func, ast.Attribute):
        base = mask.func.value
        if isinstance(base, ast.Subscript) and isinstance(base.slice, ast.Constant):
            return str(base.slice.value), ast.unparse(mask.args[0]) if mask.args else ""
    return None


def _split_top(rhs: str, sep: str = "+") -> list[str]:
    parts, depth, cur = [], 0, ""
    for ch in rhs:
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        if ch == sep and depth == 0:
            parts.append(cur.strip())
            cur = ""
        else:
            cur += ch
    if cur.strip():
        parts.append(cur.strip())
    return parts


class _Finder(ast.NodeVisitor):
    def __init__(self, source: str, script: str) -> None:
        self.source = source
        self.script = script
        self.lines = source.splitlines()
        self.variants: list[Variant] = []
        self.parents: dict[ast.AST, ast.AST] = {}
        self.group_split_cols: set[str] = set()
        self.known_cols: set[str] = set()  # data headers + names used as df["..."] in the script

    # ------------------------------------------------------------------ helpers
    def _snippet(self, node: ast.AST) -> str:
        return self.lines[node.lineno - 1].strip() if 0 < node.lineno <= len(self.lines) else ""

    def _add(self, node: ast.AST, kind: str, change: str, edits: list[Edit], terms: list[str] | None = None,
             implicit: bool = False, tag: str = "") -> None:
        site_id = f"{self.script}:{node.lineno}:{kind}{(':' + tag) if tag else ''}"
        self.variants.append(Variant(
            script=self.script, site_id=site_id, kind=kind, line=node.lineno, snippet=self._snippet(node),
            change=change, edits=edits, evidence_terms=(terms or []) + EVIDENCE_WORDS.get(kind, []),
            implicit_default=implicit,
        ))

    def _replace(self, node: ast.AST, text: str) -> list[Edit]:
        s, e = _span(node)
        return [Edit(s, e, text)]

    def _call_with(self, call: ast.Call, key: str, value: object | None) -> str:
        """Unparse `call` with keyword `key` set to `value` (None = remove)."""
        new = copy.deepcopy(call)
        new.keywords = [k for k in new.keywords if k.arg != key]
        if value is not None:
            new.keywords.append(ast.keyword(arg=key, value=ast.Constant(value)))
        return ast.unparse(new)

    # ------------------------------------------------------------------ prepass
    def prepass(self, tree: ast.AST) -> None:
        for parent in ast.walk(tree):
            for child in ast.iter_child_nodes(parent):
                self.parents[child] = parent
        # Same column selected with different constants in several filters =
        # splitting into groups (cond == 1 / cond == 0), not excluding rows.
        seen: dict[str, set[str]] = {}
        for node in ast.walk(tree):
            if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Load):
                mask = node.slice.elts[0] if isinstance(node.slice, ast.Tuple) and node.slice.elts else node.slice
                sig = _mask_signature(mask) if _is_mask(mask) else None
                if sig:
                    seen.setdefault(sig[0], set()).add(sig[1])
        self.group_split_cols = {col for col, consts in seen.items() if len(consts) > 1}
        for node in ast.walk(tree):
            if isinstance(node, ast.Subscript):
                sl = node.slice
                if isinstance(sl, ast.Constant) and isinstance(sl.value, str):
                    self.known_cols.add(sl.value)
            elif isinstance(node, ast.Attribute) and isinstance(node.ctx, ast.Store):
                pass

    # ------------------------------------------------------------------ visitors
    def visit_JoinedStr(self, node: ast.JoinedStr) -> None:
        return  # f-string internals: Python < 3.12 reports wrong offsets, and they only format output

    def visit_Subscript(self, node: ast.Subscript) -> None:
        if isinstance(node.ctx, ast.Load):
            self._row_filter(node)
            self._list_index(node)
        self.generic_visit(node)

    def visit_Assign(self, node: ast.Assign) -> None:
        if isinstance(node.value, ast.List):
            self._list_drop(node.value, ", ".join(_src(self.source, t) for t in node.targets))
        self.generic_visit(node)

    def visit_Compare(self, node: ast.Compare) -> None:
        self._sd_cutoff(node)
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        name = _func_name(node.func)
        for arg in [*node.args, *[k.value for k in node.keywords if k.arg in ("formula", "re_formula")]]:
            if isinstance(arg, ast.Constant) and isinstance(arg.value, str) and "~" in arg.value and name in MODEL_FUNCS | {"from_formula"}:
                self._formula(arg)
        for arg in node.args:
            if isinstance(arg, ast.List) and name not in RESHAPE_FUNCS:
                self._list_drop(arg, f"{name}(...)")
        self._kwarg_catalog(node, name)
        self._estimator_swap(node, name)
        if name in ("any", "all") and isinstance(node.func, ast.Attribute):
            other = "all" if name == "any" else "any"
            self._add(node, "any_all", f"`.{name}(...)` 改为 `.{other}(...)`（任一满足 ↔ 全部满足）",
                      self._replace(node.func, f"{_src(self.source, node.func.value)}.{other}"), tag=other)
        self.generic_visit(node)

    def visit_For(self, node: ast.For) -> None:
        self._joint_model(node)
        self.generic_visit(node)

    def visit_BinOp(self, node: ast.BinOp) -> None:
        self._bool_swap(node)
        self.generic_visit(node)

    # ------------------------------------------------------------------ catalog
    def _row_filter(self, node: ast.Subscript) -> None:
        val, sl = node.value, node.slice
        is_loc = isinstance(val, ast.Attribute) and val.attr == "loc"
        mask = sl.elts[0] if is_loc and isinstance(sl, ast.Tuple) and sl.elts else sl
        if not _is_mask(mask):
            return
        sig = _mask_signature(mask)
        if sig and sig[0] in self.group_split_cols:
            return  # group split, not an exclusion
        base = val.value if is_loc else val
        if is_loc and isinstance(sl, ast.Tuple) and len(sl.elts) > 1:
            text = f"{_src(self.source, base)}.loc[:, {', '.join(_src(self.source, e) for e in sl.elts[1:])}]"
        else:
            text = _src(self.source, base)
        self._add(node, "row_filter", f"去掉行筛选 `{_src(self.source, mask)[:80]}`（保留全部行）",
                  self._replace(node, text), terms=_str_consts(mask))

    def _list_index(self, node: ast.Subscript) -> None:
        if isinstance(node.slice, ast.List):
            self._list_drop(node.slice, _src(self.source, node.value))

    def _list_drop(self, lst: ast.List, owner: str) -> None:
        items = lst.elts
        if not (2 <= len(items) <= 12) or not all(isinstance(e, ast.Constant) and isinstance(e.value, str) for e in items):
            return
        if not all(e.value in self.known_cols for e in items):
            return  # not a list of column names (e.g. np.select choices, labels)
        for i, e in enumerate(items):
            rest = [_src(self.source, x) for j, x in enumerate(items) if j != i]
            self._add(lst, "list_drop", f"从 `{owner}` 的列表中去掉 {e.value!r}",
                      self._replace(lst, "[" + ", ".join(rest) + "]"), terms=[e.value], tag=e.value)

    def _bool_chain(self, node: ast.AST, op: type) -> list[ast.AST]:
        if isinstance(node, ast.BinOp) and isinstance(node.op, op):
            return self._bool_chain(node.left, op) + self._bool_chain(node.right, op)
        return [node]

    def _bool_swap(self, node: ast.BinOp) -> None:
        """Row conditions joined with & or |: join one pair with the other
        operator ("fails either check" <-> "fails both checks")."""
        if not isinstance(node.op, (ast.BitAnd, ast.BitOr)):
            return
        parent = self.parents.get(node)
        if isinstance(parent, ast.BinOp) and type(parent.op) is type(node.op):
            return  # handle the whole chain once, at its top
        op = type(node.op)
        parts = self._bool_chain(node, op)
        if not (2 <= len(parts) <= 5):
            return
        sym, other = ("&", "|") if op is ast.BitAnd else ("|", "&")
        src = [_src(self.source, p) for p in parts]
        wrap = lambda t, n: t if isinstance(n, (ast.Call, ast.Subscript, ast.Name, ast.Attribute)) or t.startswith("(") else f"({t})"
        src = [wrap(t, n) for t, n in zip(src, parts)]
        for i in range(len(parts)):
            for k in range(i + 1, len(parts)):
                pair = f"({src[i]} {other} {src[k]})"
                rest = [t for j, t in enumerate(src) if j not in (i, k)]
                text = f" {sym} ".join([pair] + rest) if rest else f"{src[i]} {other} {src[k]}"
                self._add(node, "bool_swap", f"`{src[i][:40]}` 与 `{src[k][:40]}` 之间的 {sym} 改为 {other}",
                          self._replace(node, f"({text})"), terms=_str_consts(parts[i]) + _str_consts(parts[k]),
                          tag=f"{i}{k}")

    def _joint_model(self, loop: ast.For) -> None:
        """A loop that fits one model per predictor (`for a in X: ... f"y ~ {a}"`)
        -> one model with every predictor of X entered together."""
        tgt = loop.target
        var = tgt.id if isinstance(tgt, ast.Name) else (
            tgt.elts[0].id if isinstance(tgt, ast.Tuple) and tgt.elts and isinstance(tgt.elts[0], ast.Name) else None)
        it = loop.iter
        if var is None or not (isinstance(it, (ast.Name, ast.Attribute, ast.List, ast.Tuple)) or (
                isinstance(it, ast.Call) and isinstance(it.func, ast.Attribute) and it.func.attr in ("items", "keys", "values") and not it.args)):
            return
        iter_src = _src(self.source, it)
        gen = f"for _x in {iter_src}" if isinstance(tgt, ast.Name) else f"for _x, *_ in {iter_src}"
        ph = re.compile(r"\{" + re.escape(var) + r"\}")
        uses_var = lambda n: any(isinstance(x, ast.Name) and x.id == var for x in ast.walk(n))
        edits: list[Edit] = []
        formulas = []
        for node in ast.walk(ast.Module(body=loop.body, type_ignores=[])):
            if isinstance(node, ast.For) and node is not loop and _src(self.source, node.target) == var:
                return  # shadowed; keep it simple
            if isinstance(node, ast.JoinedStr) and uses_var(node):
                parent = self.parents.get(node)
                if isinstance(parent, ast.keyword) and parent.arg in ("re_formula", "vc_formula"):
                    continue
                text = ast.unparse(node)
                if not text.startswith("f") or "~" not in text:
                    continue
                q, body = text[1], text[2:-1]
                lhs, rhs = body.split("~", 1)
                if not ph.search(rhs) or ph.search(lhs):
                    continue
                terms = _split_top(rhs)
                a_terms = [t for t in terms if ph.search(t)]
                if any("{" in ph.sub("", t) and var in ph.sub("", t) for t in a_terms):
                    continue
                other = [t for t in terms if not ph.search(t)]
                joined = " + ".join(ph.sub("{_x}", t) for t in a_terms)
                sep = '" + "' if q == "'" else "' + '"
                others = ", ".join(f"f{q}{t}{q}" for t in other)
                expr = f"(f{q}{lhs.rstrip()} ~ {q} + {sep}.join([{others}] + [f{q}{joined}{q} {gen}]))"
                edits += self._replace(node, expr)
                formulas.append(text)
        if not formulas:
            return
        for node in ast.walk(ast.Module(body=loop.body, type_ignores=[])):
            if isinstance(node, ast.List) and any(uses_var(e) for e in node.elts):
                keep = [ast.unparse(e) for e in node.elts if not uses_var(e)]
                per = [re.sub(r"\b" + re.escape(var) + r"\b", "_x", ast.unparse(e)) for e in node.elts if uses_var(e)]
                expr = f"([{', '.join(keep)}] + [_e {gen} for _e in ({', '.join(per)},)])"
                edits += self._replace(node, expr)
        self._add(loop, "joint_model",
                  f"循环里每次只放一个 `{var}` 分别建模（{formulas[0][:60]}）→ `{iter_src}` 里的全部一起放进同一个模型",
                  edits, terms=[var])

    def _estimator_swap(self, node: ast.Call, name: str) -> None:
        """Fixed table of estimator alternatives for a hand-written penalised fit."""
        if "firth" in name.lower() and len(node.args) == 2 and not node.keywords:
            X, y = (_src(self.source, a) for a in node.args)
            lr = "__import__('sklearn.linear_model', fromlist=['_']).LogisticRegression"
            self._add(node, "estimator", f"`{name}` (Firth 惩罚 logistic) 改为 L2 岭惩罚 logistic (C=1)",
                      self._replace(node, f"{lr}(C=1.0, fit_intercept=False, max_iter=1000).fit({X}, {y}).coef_.ravel()"),
                      tag="ridge")
            sm = "__import__('statsmodels.api', fromlist=['_']).Logit"
            self._add(node, "estimator", f"`{name}` (Firth 惩罚 logistic) 改为普通最大似然 logistic",
                      self._replace(node, f"{sm}({y}, {X}).fit(disp=0).params"), tag="mle")

    def _formula(self, const: ast.Constant) -> None:
        formula = const.value
        lhs, rhs = formula.split("~", 1)
        terms = _split_top(rhs)
        real = [t for t in terms if t not in ("1", "0", "-1")]
        for t in real:
            if len(real) < 2:
                break
            if t.startswith("-"):
                continue
            new_rhs = " + ".join(x for x in terms if x != t)
            self._add(const, "formula_term", f"公式 `{formula.strip()}` 去掉项 `{t}`",
                      self._replace(const, repr(f"{lhs}~ {new_rhs}")), terms=[t], tag=t)
        for t in real:
            if "*" in t:
                new_rhs = " + ".join(x if x != t else x.replace("*", "+") for x in terms)
                self._add(const, "formula_interaction", f"公式 `{formula.strip()}` 中 `{t}` 改为只含主效应",
                          self._replace(const, repr(f"{lhs}~ {new_rhs}")), terms=[t], tag=t)

    def _sd_cutoff(self, node: ast.Compare) -> None:
        cuts = (2.0, 2.5, 3.0, 3.5)
        if len(node.comparators) != 1:
            return
        comp = node.comparators[0]
        if not (isinstance(comp, ast.Constant) and isinstance(comp.value, (int, float)) and float(comp.value) in cuts):
            return
        left_src = _src(self.source, node.left)
        if "abs" not in left_src:
            return
        for c in cuts:
            if c != float(comp.value):
                self._add(node, "sd_cutoff", f"离群截断 {comp.value} 改为 {c}", self._replace(comp, repr(c)), tag=str(c))

    def _kwarg_catalog(self, node: ast.Call, name: str) -> None:
        kw = {k.arg: k.value for k in node.keywords if k.arg}
        src = self.source

        def const(key: str) -> object:
            v = kw.get(key)
            return v.value if isinstance(v, ast.Constant) else None

        if name == "ttest_ind":
            if "equal_var" in kw:
                cur = const("equal_var")
                if isinstance(cur, bool):
                    self._add(node, "welch", f"equal_var={cur} 改为 {not cur}",
                              self._replace(node, self._call_with(node, "equal_var", not cur)))
            else:
                self._add(node, "welch", "未写 equal_var（默认 Student t，方差齐）；改为 Welch",
                          self._replace(node, self._call_with(node, "equal_var", False)), implicit=True)

        if "alternative" in kw and const("alternative") in ("greater", "less"):
            self._add(node, "alternative", f"alternative={const('alternative')!r} 改为双尾",
                      self._replace(node, self._call_with(node, "alternative", "two-sided")))

        if name in ("pearsonr", "spearmanr") and isinstance(node.func, (ast.Name, ast.Attribute)):
            other = "spearmanr" if name == "pearsonr" else "pearsonr"
            new = copy.deepcopy(node)
            if isinstance(new.func, ast.Name):
                # a bare name may not be imported in the other form; go through scipy.stats
                new.func = ast.parse(f"__import__('scipy.stats', fromlist=['_']).{other}", mode="eval").body
            else:
                new.func.attr = other
            text = ast.unparse(new)
            self._add(node, "corr_method", f"{name} 改为 {other}", self._replace(node, text))

        if name == "fit" and isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Call):
            recv = _func_name(node.func.value.func)
            if recv in COVTYPE_FUNCS:
                cur = const("cov_type")
                if cur is None and "cov_type" not in kw:
                    self._add(node, "cov_type", "未写 cov_type（默认经典标准误）；改为 HC3",
                              self._replace(node, self._call_with(node, "cov_type", "HC3")), implicit=True)
                elif isinstance(cur, str) and cur != "cluster":
                    alt = "nonrobust" if cur != "nonrobust" else "HC3"
                    self._add(node, "cov_type", f"cov_type={cur!r} 改为 {alt!r}",
                              self._replace(node, self._call_with(node, "cov_type", alt)))
            if recv == "mixedlm":
                cur = const("reml")
                if "reml" not in kw:
                    self._add(node, "reml", "未写 reml（默认 REML）；改为 ML",
                              self._replace(node, self._call_with(node, "reml", False)), implicit=True)
                elif isinstance(cur, bool):
                    self._add(node, "reml", f"reml={cur} 改为 {not cur}",
                              self._replace(node, self._call_with(node, "reml", not cur)))

        if name == "mixedlm" and "re_formula" in kw:
            self._add(node, "random_slope", f"去掉随机斜率 re_formula={_src(src, kw['re_formula'])}（只留随机截距）",
                      self._replace(node, self._call_with(node, "re_formula", None)))

        if name == "anova_lm":
            cur = const("typ")
            if "typ" not in kw:
                for t in (2, 3):
                    self._add(node, "anova_type", f"未写 typ（默认 Type I 序列平方和）；改为 Type {t}",
                              self._replace(node, self._call_with(node, "typ", t)), implicit=True, tag=str(t))
            elif cur is not None:
                for t in (1, 2, 3):
                    if str(t) != str(cur):
                        self._add(node, "anova_type", f"typ={cur} 改为 {t}",
                                  self._replace(node, self._call_with(node, "typ", t)), tag=str(t))

        if name == "multipletests" and "method" in kw:
            cur = const("method")
            for m in ("holm", "fdr_bh", "bonferroni"):
                if m != cur:
                    self._add(node, "multitest", f"多重校正 {cur!r} 改为 {m!r}",
                              self._replace(node, self._call_with(node, "method", m)), tag=m)

        if name in ("dropna", "fillna") and isinstance(node.func, ast.Attribute):
            parent = self.parents.get(node)
            if not (isinstance(parent, ast.Expr)):  # inplace calls have no value to splice
                self._add(node, name, f"去掉 `.{name}(...)`",
                          self._replace(node, _src(src, node.func.value)),
                          terms=_str_consts(node))


def find_variants(source: str, script: str, columns: set[str] | None = None) -> list[Variant]:
    """columns: column names read from the data files' headers (code reads them)."""
    tree = ast.parse(source)
    finder = _Finder(source, script)
    finder.known_cols |= set(columns or ())
    finder.prepass(tree)
    finder.visit(tree)
    return finder.variants


def apply_edits(source: str, edits: list[Edit]) -> str:
    lines = source.splitlines(keepends=True)
    offsets = [0]
    for ln in lines:
        offsets.append(offsets[-1] + len(ln))

    def pos(lc: tuple[int, int]) -> int:
        # ast col offsets are in UTF-8 bytes; convert to str index on that line
        line = lines[lc[0] - 1]
        return offsets[lc[0] - 1] + len(line.encode("utf-8")[: lc[1]].decode("utf-8", errors="ignore"))

    out = source
    for e in sorted(edits, key=lambda x: pos(x.start), reverse=True):
        a, b = pos(e.start), pos(e.end)
        out = out[:a] + e.text + out[b:]
    return out


def _locate(src: str, find: str) -> tuple[tuple[int, int], tuple[int, int]]:
    idx = src.index(find)
    line = src[:idx].count("\n") + 1
    col = len(src[:idx].rsplit("\n", 1)[-1].encode("utf-8"))
    end_line = line + find.count("\n")
    if "\n" in find:
        end_col = len(find.rsplit("\n", 1)[-1].encode("utf-8"))
    else:
        end_col = col + len(find.encode("utf-8"))
    return (line, col), (end_line, end_col)


def alternatives_from_file(spec: list[dict], sources: dict[str, str]) -> list[Variant]:
    """User- or model-supplied alternatives.

    Each item: {"script", "why", "edits": [{"find", "replace"}, ...]} (or a single
    "find"/"replace"). Every `find` must occur exactly once in the script. This is
    how alternatives code cannot invent (a different threshold, a different
    variable construction) enter the same re-run machinery.
    """
    out: list[Variant] = []
    for i, alt in enumerate(spec):
        script = alt["script"]
        src = sources[script]
        edits_in = alt.get("edits") or [{"find": alt["find"], "replace": alt["replace"]}]
        edits = []
        for e in edits_in:
            if src.count(e["find"]) != 1:
                raise ValueError(f"alternative {i}: `find` must occur exactly once in {script}")
            start, end = _locate(src, e["find"])
            edits.append(Edit(start, end, e["replace"]))
        line = min(e.start[0] for e in edits)
        first = edits_in[0]
        kind = alt.get("kind", "alt")
        out.append(Variant(
            script=script, site_id=f"{script}:{line}:{kind}:{i}", kind=kind, line=line,
            snippet=src.splitlines()[line - 1].strip(),
            change=alt.get("why") or f"`{first['find'][:60]}` → `{first['replace'][:60]}`",
            edits=edits, evidence_terms=alt.get("terms", []),
            diff=[(e["find"], e["replace"]) for e in edits_in], category=alt.get("category", ""),
            meta=dict(alt.get("meta") or {}),
        ))
    return out


def _pos(source: str, lc: tuple[int, int]) -> int:
    lines = source.splitlines(keepends=True)
    return sum(len(x) for x in lines[: lc[0] - 1]) + len(lines[lc[0] - 1].encode("utf-8")[: lc[1]].decode("utf-8", errors="ignore"))


def edit_diff(source: str, edits: list[Edit]) -> list[tuple[str, str]]:
    """(old text, new text) for each edit, for showing a change to a reader."""
    return [(source[_pos(source, e.start):_pos(source, e.end)], e.text) for e in edits]


def decoy_variants(source: str, script: str, limit: int = 2) -> list[Variant]:
    """Changes that are wrong by construction, used only to check the reasonableness
    judge (never run, never reported as forks):
    - swap the outcome with the first predictor in a model formula (changes the question)
    - invert a row filter (keep only the rows the analysis meant to drop)
    - keep only the first 50 rows after reading the data (arbitrary data loss)
    """
    tree = ast.parse(source)
    lines = source.splitlines()
    out: list[Variant] = []

    def add(node, kind, change, text_node, text):
        s, e = _span(text_node)
        out.append(Variant(script=script, site_id=f"{script}:{node.lineno}:decoy:{kind}:{len(out)}", kind="decoy",
                           line=node.lineno, snippet=lines[node.lineno - 1].strip(), change=change,
                           edits=[Edit(s, e, text)], category=kind))

    in_fstring = {id(n) for f in ast.walk(tree) if isinstance(f, ast.JoinedStr) for n in ast.walk(f)}
    n_swap = n_inv = n_head = 0
    for node in ast.walk(tree):
        if id(node) in in_fstring:
            continue
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.count("~") == 1 and n_swap < limit:
            lhs, rhs = node.value.split("~")
            terms = _split_top(rhs)
            if re.fullmatch(r"\s*[A-Za-z_][A-Za-z0-9_]*\s*", lhs) and terms and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", terms[0]):
                new = f"{terms[0]} ~ " + " + ".join([lhs.strip(), *terms[1:]])
                add(node, "swap_outcome", f"公式 `{node.value.strip()}` 改为 `{new}`", node, repr(new))
                n_swap += 1
        elif isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Load) and n_inv < limit:
            val, sl = node.value, node.slice
            is_loc = isinstance(val, ast.Attribute) and val.attr == "loc"
            mask = sl.elts[0] if is_loc and isinstance(sl, ast.Tuple) and sl.elts else sl
            if _is_mask(mask) and not isinstance(sl, ast.Tuple):
                m = _src(source, mask)
                add(node, "invert_filter", f"行筛选 `{m[:80]}` 改为 `~({m[:80]})`", mask, f"~({m})")
                n_inv += 1
        elif isinstance(node, ast.Call) and _func_name(node.func) in ("read_csv", "read_excel", "read_table") and n_head < 1:
            add(node, "head50", "读入数据后只取前 50 行（`.head(50)`）", node, f"{_src(source, node)}.head(50)")
            n_head += 1
    return out
