import { describe, expect, it } from 'vitest';
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from '../authSchemas';

describe('authSchemas', () => {
  it('validates sign-in credentials', () => {
    expect(
      signInSchema.safeParse({
        email: 'aarav@roastandhearth.in',
        password: 'password123',
      }).success,
    ).toBe(true);

    expect(
      signInSchema.safeParse({
        email: 'invalid-email',
        password: '123',
      }).success,
    ).toBe(false);
  });

  it('rejects mismatched sign-up passwords', () => {
    const res = signUpSchema.safeParse({
      fullName: 'Aarav Sharma',
      email: 'aarav@roastandhearth.in',
      password: 'Password@123',
      confirmPassword: 'Password@999',
    });
    expect(res.success).toBe(false);
  });

  it('validates forgot and reset password schemas', () => {
    expect(
      forgotPasswordSchema.safeParse({ email: 'ops@foodos.in' }).success,
    ).toBe(true);
    expect(
      resetPasswordSchema.safeParse({
        password: 'NewPassword@1',
        confirmPassword: 'NewPassword@1',
      }).success,
    ).toBe(true);
  });
});
