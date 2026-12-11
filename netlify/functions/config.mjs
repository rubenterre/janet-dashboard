import { publicCfg, respond } from "./_shared.mjs";
export default async () => respond(publicCfg(), 300);
export const config = { path: ["/config", "/health"] };
