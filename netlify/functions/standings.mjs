import { sources, respond } from "./_shared.mjs";
export default async () => respond(await sources.standings(), 300);
export const config = { path: "/laliga/standings" };
