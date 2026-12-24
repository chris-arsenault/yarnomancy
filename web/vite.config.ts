export default {
  build: { assetsDir: "static" },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:4180",
      "/assets/": "http://127.0.0.1:4180",
    },
  },
};
