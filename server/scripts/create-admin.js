/**
 * Creates (or promotes) the Super Admin account. Admin access is never available through
 * public registration; it is granted only by someone with shell access to the server.
 *
 *   npm run create-admin -- --email admin@example.org --name "Platform Admin"
 *
 * The password is read from SUPER_ADMIN_PASSWORD, or asked for interactively.
 * Use --promote to add the super_admin role to an existing account.
 */
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { User } from '../src/modules/users/user.model.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';
import { email as emailSchema, password as passwordSchema } from '../src/common/validation.js';

const { values } = parseArgs({
  options: {
    email: { type: 'string', default: process.env.SUPER_ADMIN_EMAIL },
    name: { type: 'string', default: process.env.SUPER_ADMIN_NAME ?? 'Platform Administrator' },
    promote: { type: 'boolean', default: false },
  },
});

async function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim();
}

async function main() {
  const email = emailSchema.parse(values.email ?? (await ask('Admin email: ')));
  await connectDatabase();
  const existing = await User.findOne({ email });

  if (existing) {
    if (!values.promote) {
      console.error(`An account with ${email} already exists. Re-run with --promote to grant it super_admin.`);
      process.exitCode = 1;
      return;
    }
    await User.updateOne({ _id: existing._id }, { $addToSet: { roles: 'super_admin' } });
    console.log(`Granted super_admin to existing account ${email}.`);
    return;
  }

  const rawPassword = process.env.SUPER_ADMIN_PASSWORD ?? (await ask('Admin password (min 8 chars, letters + numbers): '));
  const parsed = passwordSchema.safeParse(rawPassword);
  if (!parsed.success) {
    console.error(`Password rejected: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
    process.exitCode = 1;
    return;
  }
  await User.create({
    name: values.name,
    email,
    roles: ['super_admin'],
    emailVerified: true,
    emailVerifiedAt: new Date(),
    passwordHash: await hashPassword(parsed.data),
  });
  console.log(`Super Admin ${email} created. Sign in at /login and open /admin.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
