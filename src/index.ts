/** Default entry point is the browser implementation.
 * Node.js, Workers and Deno resolve to `xmldom.ts` through the export conditions.
 */
export * from "./browser.js";
