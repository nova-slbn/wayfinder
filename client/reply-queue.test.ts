import { it, vi, expect } from "vitest";
vi.mock("./web", () => ({ readStorage: () => null, writeStorage: () => {} }));
import { setQueued, deliver, queueOf } from "./reply-queue";
it("does not lose another edit or repeat delivery from the pill", async () => {
  setQueued("a", "1", "one");
  await expect(
    deliver("a", async () => {
      throw Error("offline");
    }),
  ).rejects.toThrow("offline");
  let done = () => {};
  const sending = deliver("a", async (parts) => {
    expect(parts).toEqual(["one"]);
    await new Promise<void>((resolve) => {
      done = resolve;
    });
  });
  setQueued("a", "1", "two");
  await expect(deliver("a", async () => {})).rejects.toThrow("genui-pending");
  done();
  await sending;
  expect(queueOf("a")).toEqual([{ id: "1", text: "two" }]);
  await deliver("a", async () => {});
  expect(queueOf("a")).toEqual([]);
});
