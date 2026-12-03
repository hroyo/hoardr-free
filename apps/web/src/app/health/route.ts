export function GET(request: Request) {
  void request.url;
  const lane = process.env.HOARDR_LANE;
  if (lane !== "dev" && lane !== "prod") {
    return Response.json({
      status: "error",
      error: "HOARDR_LANE must be explicitly set to dev or prod before the web app serves traffic."
    }, { status: 500 });
  }

  return Response.json({
    status: "ok",
    lane,
    version: process.env.HOARDR_VERSION ?? "0.0.0",
    revision: process.env.HOARDR_REVISION ?? process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "unknown"
  });
}
