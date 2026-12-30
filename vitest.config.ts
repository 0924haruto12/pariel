import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // ノートの実験を丸ごと計算するテストは、負荷の高い環境では既定の5秒を超える
    testTimeout: 30_000,
  },
});
