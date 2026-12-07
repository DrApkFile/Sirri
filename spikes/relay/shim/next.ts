// Stand-in for next/server: route handlers are standard Request -> Response.
export const NextResponse = {
  json(body: unknown, init?: ResponseInit): Response {
    return Response.json(body, init);
  },
};
/** Next's after(): run once the response is sent. Here: in the background. */
export function after(task: () => unknown): void {
  queueMicrotask(() => {
    Promise.resolve().then(task).catch((e) => console.warn("after() task failed", e));
  });
}
