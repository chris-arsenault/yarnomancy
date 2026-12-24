import { networkInterfaces } from "node:os";

const lan = Object.values(networkInterfaces())
  .flat()
  .find((address) => address?.family === "IPv4" && !address.internal)?.address;
const host = process.env.BIND_ADDR || lan || "127.0.0.1";
const target = "http://" + host + ":" + (process.env.PORT || "26004");
export default {
  build: { assetsDir: "static" },
  server: {
    host,
    port: 26005,
    strictPort: true,
    proxy: Object.fromEntries(
      ["/api", "/assets/", "/mcp"].map((path) => [
        path,
        { target, changeOrigin: true },
      ]),
    ),
  },
};
