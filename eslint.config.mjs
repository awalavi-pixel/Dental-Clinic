import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "no-restricted-imports": ["error", { name: "next/link", message: "Use Link from @/components/link: this one asks the server about every page that is linked on the screen." }],
      "no-restricted-syntax": [
        "error",
        { selector: "JSXOpeningElement[name.name='form']", message: "Use <Form> from @/components/form: a bare <form> puts its fields in the address when submitted before the page has loaded." },
      ],
    },
  },
  globalIgnores([".next/**", "node_modules/**", "drizzle/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
]);
