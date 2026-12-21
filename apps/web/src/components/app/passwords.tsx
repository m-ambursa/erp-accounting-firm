'use client';
import { passwordSchema } from '@ap/shared';
import { z } from 'zod';
import type { Field } from './form';

const HELP = 'At least 12 characters, with upper case, lower case and a number.';
export const passwordFields = (withCurrent: boolean): Field[] => [
  ...(withCurrent ? [{ name: 'currentPassword', label: 'Current password', type: 'password', autoComplete: 'current-password', wide: true, required: true } as Field] : []),
  { name: 'password', label: 'New password', type: 'password', autoComplete: 'new-password', help: HELP, wide: true, required: true },
  { name: 'repeat', label: 'Repeat new password', type: 'password', autoComplete: 'new-password', wide: true, required: true },
];
export const newPassword = (withCurrent: boolean) => z.object({ currentPassword: withCurrent ? z.string().min(1, 'Required') : z.string().optional(), password: passwordSchema, repeat: z.string() }).refine((v) => v.password === v.repeat, { message: 'The passwords do not match', path: ['repeat'] });
