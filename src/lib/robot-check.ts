let started = false;

/**
 * The host's hidden check that a person is registering, not a program. It is loaded only on the
 * registration screens, so no other page waits for it. /api/signup asks for the result.
 */
export function startRobotCheck(): void {
  if (started || window.location.protocol !== "https:") return;
  started = true;
  void import("botid/client/core").then(
    ({ initBotId }) => initBotId({ protect: [{ path: "/api/signup", method: "POST" }] }),
    () => {
      started = false;
    },
  );
}
