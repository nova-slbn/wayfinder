import { expect, it, vi } from "vitest";
import { confirmAnswer } from "./answer";
it("only confirms a delivered answer", async () => {
  const confirm = vi.fn();
  await expect(
    confirmAnswer(
      "test",
      async () => {
        throw Error("offline");
      },
      confirm,
    ),
  ).rejects.toThrow("offline");
  expect(confirm).not.toHaveBeenCalled();
  const sent = confirmAnswer("done", async () => {}, confirm);
  expect(confirm).not.toHaveBeenCalled();
  await sent;
  expect(confirm).toHaveBeenCalledWith("done");
});
