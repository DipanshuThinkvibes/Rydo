import { z } from 'zod';

/** Blood groups people can pick. */
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const opt = <T extends z.ZodTypeAny>(t: T) => z.preprocess(blank, t.nullable().optional());
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a phone number');

/**
 * Extra profile fields on Edit profile. Work details live with the company (what HR saw at sign-up); personal details and the
 * alternate contact are private to the person. Every field is optional; an empty box clears it.
 */
export const profileDetailsSchema = z.object({
  work: z
    .object({
      designation: opt(z.string().trim().min(2, 'Enter your job title').max(80)),
      department: opt(z.string().trim().min(1).max(80)),
      office: opt(z.string().trim().min(1).max(120)),
      managerName: opt(z.string().trim().min(2, "Enter your manager's name").max(80)),
      managerEmail: opt(z.string().trim().toLowerCase().email("Enter your manager's work email").max(200)),
    })
    .optional(),
  personal: z
    .object({
      dateOfBirth: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 1995-04-21').refine((d) => new Date(d) < new Date(), 'That date is in the future')),
      bloodGroup: opt(z.enum(BLOOD_GROUPS)),
      homeAddress: opt(z.string().trim().min(5, 'Enter your address').max(300)),
    })
    .optional(),
  alternate: z
    .object({
      altPhone: opt(phone),
      personalEmail: opt(z.string().trim().toLowerCase().email('Enter a valid email').max(200)),
    })
    .optional(),
});
export type ProfileDetailsInput = z.infer<typeof profileDetailsSchema>;

export interface ProfileDetails {
  work: { employeeId: string | null; designation: string | null; department: string | null; office: string | null; managerName: string | null; managerEmail: string | null; editable: boolean };
  personal: { dateOfBirth: string | null; bloodGroup: string | null; homeAddress: string | null };
  alternate: { altPhone: string | null; personalEmail: string | null };
}
