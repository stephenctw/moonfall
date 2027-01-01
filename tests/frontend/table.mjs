export const url =
  "http://127.0.0.1:" + (process.env.MOONFALL_TEST_PORT || 5173);
export const address = (i) => "0x" + String(i + 1).padStart(40, "0");
