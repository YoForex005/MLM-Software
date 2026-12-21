import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const RAW_HEX_PATTERN =
  "/(?:^|[^A-Za-z0-9_-])#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})(?![A-Za-z0-9_-])/";
const RAW_COLOR_FN_PATTERN = "/\\b(?:rgba?|hsla?|oklch|oklab)\\s*\\(/i";

const eslintConfig = [
  {
    ignores: [
      ".next/**",
      "out/**",
      "build/**",
      "node_modules/**",
      "next-env.d.ts",
    ],
  },
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx,js,jsx}"],
    rules: {
      "@next/next/no-img-element": "off",
      "no-restricted-syntax": [
        "error",
        {
          selector: `Literal[value=${RAW_HEX_PATTERN}]`,
          message:
            "Hardcoded hex color literal is forbidden in apps/web/src. Use Vantora semantic CSS variables or Tailwind theme tokens from globals.css.",
        },
        {
          selector: `Literal[value=${RAW_COLOR_FN_PATTERN}]`,
          message:
            "Hardcoded rgb/hsl/oklch/oklab color literal is forbidden in apps/web/src. Use Vantora semantic CSS variables or Tailwind theme tokens from globals.css.",
        },
        {
          selector: `TemplateElement[value.raw=${RAW_HEX_PATTERN}]`,
          message:
            "Hardcoded hex color literal is forbidden inside template strings in apps/web/src. Use Vantora semantic CSS variables or Tailwind theme tokens from globals.css.",
        },
        {
          selector: `TemplateElement[value.raw=${RAW_COLOR_FN_PATTERN}]`,
          message:
            "Hardcoded rgb/hsl/oklch/oklab color literal is forbidden inside template strings in apps/web/src. Use Vantora semantic CSS variables or Tailwind theme tokens from globals.css.",
        },
      ],
    },
  },
];

export default eslintConfig;
