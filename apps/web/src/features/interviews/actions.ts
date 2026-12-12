"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { interviewRequest, week } from "./loaders";

const key = z.string().regex(/^[\w-]{1,128}$/);
const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("issue"),
    poll: key,
    candidates: z.array(z.email()).min(1).max(50),
    panel: z.array(z.email()).min(2).max(49),
    automatic: z.boolean(),
  }),
  z.object({
    action: z.enum(["draft", "release", "send", "confirm"]),
    poll: key,
    booking: z.string().regex(/^[\w-]{43}$/),
  }),
]);
export async function manageInterview(request: unknown) {
  const parsed = input.safeParse(request);
  if (!parsed.success)
    return {
      error: "Check the email addresses and select at least two interviewers.",
    };
  const cmd = parsed.data;
  const { poll, voters, slots } = await week(cmd.poll);
  if (cmd.action === "issue") {
    if (poll.status !== "open" || poll.kind !== "time" || !poll.timeZone)
      return { error: "Choose an open timed poll with a time zone." };
    const panel = voters.filter((v) => cmd.panel.includes(v.email));
    if (
      panel.length !== cmd.panel.length ||
      cmd.candidates.some((c) => cmd.panel.includes(c.toLowerCase()))
    )
      return { error: "Choose distinct interviewers and candidates." };
    if (
      !slots.some(
        (slot) => panel.filter((v) => v.yes.includes(slot.id)).length >= 2,
      )
    )
      return {
        error: "Choose two interviewers who voted yes for the same hour.",
      };
  }
  const result = await interviewRequest(cmd);
  if (cmd.action === "draft") {
    const draft = z
      .object({
        url: z
          .string()
          .startsWith("https://calendar.google.com/calendar/r/eventedit?"),
      })
      .safeParse(result);
    return draft.success
      ? { url: draft.data.url }
      : {
          error:
            "Check the reservation and current votes before opening Calendar.",
        };
  }
  revalidatePath("/interviews", "layout");
  revalidatePath("/events");
  if (!z.object({ ok: z.literal(true) }).safeParse(result).success)
    return {
      error:
        "Could not confirm the change. Refresh and check the reservation before retrying.",
    };
  return { ok: true };
}
