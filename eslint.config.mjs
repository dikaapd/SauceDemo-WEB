import js from "@eslint/js";
import globals from "globals";
import eslintConfigPrettier from "eslint-config-prettier";

export default [
  {
    ignores: ["node_modules/**", "reports/**", "screenshots/**", "coverage/**"],
  },

  js.configs.recommended,

  {
    files: ["**/*.js"],

    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",

      globals: {
        ...globals.node,
        ...globals.mocha,
      },
    },

    rules: {
      "no-var": "error",
      "prefer-const": "error",
      eqeqeq: ["error", "always"],

      "no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],

      "no-console": "off",
    },
  },

  // Browser context used by Selenium executeScript()
  {
    files: [
      "tests/api/api-discovery-v2.test.js",
      "tests/network/network-api-response.test.js",
      "tests/network/network-error-handling.test.js",
      "tests/network/network-inventory.test.js",
      "tests/network/network-performance.test.js",
      "tests/network/network-reliability.test.js",
      "tests/network/network-security-headers.test.js",
      "tests/network/network-workflows.test.js",
    ],

    languageOptions: {
      globals: {
        document: "readonly",
      },
    },
  },

  eslintConfigPrettier,
];
