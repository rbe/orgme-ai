// ESLint is the one linter. This is the flat config for the server and the
// page. Add rules here. Do not add a second linter.
import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".claude/", "apm_modules/", "build/", "coverage/", "docs/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["server/**", "*.config.*"], languageOptions: { globals: { ...globals.node } } },
  {
    files: ["ui/**", "page/**"],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: { ...globals.browser } },
  },
);
