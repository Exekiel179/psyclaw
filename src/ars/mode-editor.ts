import { CustomEditor } from "@earendil-works/pi-coding-agent";
import type { EditorOptions, EditorTheme, TUI } from "@earendil-works/pi-tui";
import type { DataAccessEntry } from "../safety/data-access.js";
import { paintSecretMentions } from "../safety/secret-marks.js";
import {
  MODE_BORDER,
  MODE_STATUS,
  type PsyClawSessionMode,
  nextSessionMode,
} from "../session/modes.js";

export const ARS_MODE_PREFIX = "ars:";
/** Status label shown while the ARS academic flow is on (it is a flow, not a mode, since 0.34). */
export const ARS_MODE_STATUS = "academic";

export function isArsModeEditorText(text: string): boolean {
  return /^ars:/i.test(text.trimStart());
}

export function enterArsModeEditorText(existing = ""): string {
  const trimmed = existing.trim();
  if (!trimmed || trimmed === "ars" || trimmed === "/ars") return `${ARS_MODE_PREFIX} `;
  if (isArsModeEditorText(existing)) return existing;
  return `${ARS_MODE_PREFIX} ${trimmed}`;
}

type KeybindingsLike = ConstructorParameters<typeof CustomEditor>[2];

/**
 * Session mode editor: Shift+Tab switches between basic mode and research mode.
 */
export class ArsModeEditor extends CustomEditor {
  private readonly restingBorder: (str: string) => string;
  private mode: PsyClawSessionMode = "basic";
  private borderPaintedMode: PsyClawSessionMode = "basic";
  onModeChange?: (mode: PsyClawSessionMode) => void;
  /** Script-only files (from .psyclaw/data-access.json); their @mentions are painted in the secret colour. */
  secretEntries: readonly DataAccessEntry[] = [];
  cwd: string | undefined;
  onCycleMode?: () => void;

  constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsLike, options?: EditorOptions) {
    super(tui, theme, keybindings, options);
    this.restingBorder = theme.borderColor ?? ((text: string) => text);
  }

  getMode(): PsyClawSessionMode {
    return this.mode;
  }

  setMode(mode: PsyClawSessionMode): void {
    if (this.mode === mode) {
      this.paintBorder();
      return;
    }
    this.mode = mode;
    this.paintBorder();
    this.onModeChange?.(mode);
    this.tui.requestRender();
  }

  cycleMode(): PsyClawSessionMode {
    const next = nextSessionMode(this.mode);
    this.setMode(next);
    return next;
  }

  statusLabel(): string | undefined {
    return MODE_STATUS[this.mode];
  }

  override handleInput(data: string): void {
    if (data === "\x1b[Z") {
      this.onCycleMode?.();
      return;
    }
    if (data === "\t") {
      const current = this.getText();
      if (current.trim() === "ars" || current.trim() === "/ars") {
        this.setText(enterArsModeEditorText());
        return;
      }
    }
    super.handleInput(data);
    this.paintBorder();
  }

  override render(width: number): string[] {
    return super.render(width).map((line) => paintSecretMentions(line, this.secretEntries, this.cwd));
  }

  override setText(text: string): void {
    super.setText(text);
    this.paintBorder();
  }

  private paintBorder(): void {
    if (this.mode === this.borderPaintedMode) return;
    this.borderPaintedMode = this.mode;
    this.borderColor = MODE_BORDER[this.mode] ?? this.restingBorder;
    this.tui.requestRender();
  }
}
