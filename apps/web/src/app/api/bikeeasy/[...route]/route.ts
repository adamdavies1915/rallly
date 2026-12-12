import { app } from "./handlers";
export const GET = (request: Request) => app.fetch(request);
export const POST = GET;
