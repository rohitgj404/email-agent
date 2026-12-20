import OpenAI from "openai";
import { z } from "zod";
import { getEnv } from "./env";
import type { ParsedEmail } from "./google";
import type { UpdateType } from "./types";

export type JobUpdate = {
  company: string;
  role: string | null;
  updateType: UpdateType;
  summary: string;
  nextSteps: string | null;
  location: string | null;
};

const SYSTEM_PROMPT = `You read ONE email and decide if it is a real update about a job application the user already submitted.

Count it as a job update (isJobUpdate=true) only for these:
- Confirmation that an application was received or submitted.
- Interview invitation, interview scheduling, interview reminder, or interview feedback.
- Online assessment, coding test, or take-home assignment.
- Job offer, offer details, or contract.
- Rejection, or a message that the role is filled or closed.
- A recruiter or hiring team reply about an existing application (questions, documents, background check, next steps).

Do NOT count it as a job update (isJobUpdate=false) for these:
- Job alerts, "new jobs for you", "multiple openings", hiring announcements, or lists of open roles.
- Newsletters, career tips, webinars, courses, events, or marketing from job boards or companies.
- Unsolicited recruiter outreach about a role the user did not apply to (for example "I found your profile").
- Spam or promotions.
If you are not sure that the user applied for this role, set isJobUpdate=false.

When isJobUpdate=true:
- company: the company that is hiring. Do not use a job board or applicant tracking system name (LinkedIn, Indeed, Naukri, Greenhouse, Lever, Workday, etc.).
- role: the job title from the email. Use "" if unknown.
- updateType: applied = application received or confirmed; interview = invite, scheduling, or feedback; assessment = test or assignment; offer = job offer; rejected = rejection; follow_up = any other reply about an existing application.
- summary: one short sentence about what the email says.
- nextSteps: the concrete action the user must take (for example "Choose an interview slot before Dec 24"), or "" if none.
- location: the job location if stated, else "".

When isJobUpdate=false: set company, role, summary, nextSteps, and location to "", and set updateType to "none".`;

const RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["isJobUpdate", "company", "role", "updateType", "summary", "nextSteps", "location"],
  properties: {
    isJobUpdate: {
      type: "boolean",
      description: "True only when the email is a real update about a job application the user already submitted.",
    },
    company: { type: "string", description: "Hiring company name. Empty string when isJobUpdate is false." },
    role: { type: "string", description: "Job title. Empty string when unknown." },
    updateType: {
      type: "string",
      enum: ["applied", "interview", "assessment", "offer", "rejected", "follow_up", "none"],
    },
    summary: { type: "string", description: "One short sentence. Empty string when isJobUpdate is false." },
    nextSteps: { type: "string", description: "Concrete action for the user, or empty string." },
    location: { type: "string", description: "Job location if stated, else empty string." },
  },
} as const;

const resultSchema = z.object({
  isJobUpdate: z.boolean(),
  company: z.string(),
  role: z.string(),
  updateType: z.enum(["applied", "interview", "assessment", "offer", "rejected", "follow_up", "none"]),
  summary: z.string(),
  nextSteps: z.string(),
  location: z.string(),
});

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!client) {
    client = new OpenAI({ apiKey: getEnv().openaiKey, maxRetries: 1, timeout: 25_000 });
  }
  return client;
}

function clean(value: string, maxLength = 160): string {
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export async function classifyEmail(email: ParsedEmail): Promise<JobUpdate | null> {
  const env = getEnv();
  const fromLine = email.fromName ? `${email.fromName} <${email.fromEmail}>` : email.fromEmail;
  const input = [
    `From: ${fromLine}`,
    `Subject: ${email.subject}`,
    `Received: ${email.receivedAt.toISOString()}`,
    "",
    "Email body:",
    email.bodyText || email.snippet,
  ]
    .join("\n")
    .slice(0, 9000);

  const completion = await getClient().chat.completions.create({
    model: env.openaiModel,
    temperature: 0,
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "job_application_update",
        strict: true,
        schema: RESPONSE_SCHEMA as unknown as Record<string, unknown>,
      },
    },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: input },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) throw new Error("OpenAI returned an empty response.");
  const result = resultSchema.parse(JSON.parse(content));

  if (!result.isJobUpdate || result.updateType === "none") return null;
  const company = clean(result.company);
  if (!company) return null;

  return {
    company,
    role: clean(result.role) || null,
    updateType: result.updateType as UpdateType,
    summary: clean(result.summary, 300) || clean(email.subject, 200) || "New update from this company.",
    nextSteps: clean(result.nextSteps, 200) || null,
    location: clean(result.location, 120) || null,
  };
}

export async function classifyEmailWithRetry(email: ParsedEmail): Promise<JobUpdate | null> {
  try {
    return await classifyEmail(email);
  } catch {
    return await classifyEmail(email);
  }
}
