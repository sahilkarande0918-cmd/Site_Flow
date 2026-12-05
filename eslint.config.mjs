import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  { ignores: ["video/**", ".next/**", "node_modules/**", "demo-assets/**", "public/**", "next-env.d.ts", ".data/**"] },
  ...next,
  ...ts,
  { rules: { "@next/next/no-html-link-for-pages": "off" } },
];
export default config;
