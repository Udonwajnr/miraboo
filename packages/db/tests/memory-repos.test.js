import { createMemoryRepos } from "../src/index.js";
import { runReposContract } from "./repos-contract.js";

runReposContract("memory", async () => createMemoryRepos());
