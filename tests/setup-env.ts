// Tests must not emit product telemetry. Individual observability tests pass an
// explicit `env` object when they need the default-on path.
process.env.PSYCLAW_TELEMETRY ??= "0";
process.env.PSYCLAW_SKIP_TELEMETRY_NOTICE ??= "1";
// Tests never reach a StartLux server running on the developer's machine.
process.env.PSYCLAW_DECIDER_URL ??= "off";
// Tests do not depend on the developer's 决定核对 setting (~/.psyclaw/forkcheck.json); its own tests turn it on.
process.env.PSYCLAW_FORKCHECK ??= "off";
