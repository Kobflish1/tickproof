declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function readFileSync(path: string): Uint8Array & {
    buffer: ArrayBuffer;
    byteOffset: number;
    byteLength: number;
  };
}

declare module "node:path" {
  const pathMod: {
    resolve: (...segments: string[]) => string;
  };
  export default pathMod;
}

declare const __dirname: string;
