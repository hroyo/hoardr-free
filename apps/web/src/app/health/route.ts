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
    lane
  });
}
