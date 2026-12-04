import nextVitals from "eslint-config-next/core-web-vitals";

const config = [
  { ignores: [".next/**", "node_modules/**", "pipeline/**", "next-env.d.ts", "test-results/**", "playwright-report/**"] },
  ...nextVitals
];

export default config;
