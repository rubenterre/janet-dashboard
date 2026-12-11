import { sources, respond } from "./_shared.mjs";
export default async () => respond(await sources.weather(), 600);
export const config = { path: "/weather" };
