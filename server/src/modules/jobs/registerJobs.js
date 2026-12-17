/**
 * Imports every module that registers job handlers or periodic tasks, so both the API process
 * and the standalone worker know about all job types.
 */
import '../notifications/email.service.js';
import '../notifications/notifications.service.js';
import '../appointments/appointments.service.js';
import '../orders/orders.service.js';
import '../inventory/inventory.service.js';
import '../medications/medications.service.js';
import '../announcements/announcements.service.js';
