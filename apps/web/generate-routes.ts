import { fileURLToPath } from "node:url";
import { Generator, getConfig } from "@tanstack/router-generator";
import { routerConfig } from "./router.config";

const root = fileURLToPath(new URL(".", import.meta.url));
await new Generator({ config: getConfig(routerConfig, root), root }).run();
