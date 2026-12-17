/**
 * Generates a VAPID key pair for browser push notifications. Put the output in server/.env.
 * The public key is safe to share with browsers; keep the private key secret.
 */
import * as webpush from 'web-push';

const keys = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:you@example.org');
