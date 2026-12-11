import { sources, respond } from "./_shared.mjs";
export default async () => respond(await sources.calendar(), 600);
export const config = { path: "/calendar" };
