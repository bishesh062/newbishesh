# Database reference

Generated from the Mongoose models by `npm run docs:db -w server`. Do not edit by hand: change
the model and run the script again. For how the collections fit together, see
[database-design.md](database-design.md).

39 collections. Every collection also has `_id`; most have `createdAt` and `updatedAt`.

## ActionToken (`actiontokens`)

| Field | Type | Required | Notes |
|---|---|---|---|
| user | ObjectId | yes | → User |
| purpose | String | yes | `email_verification`, `password_reset`, `mfa_login` |
| tokenHash | String | yes |  |
| expiresAt | Date | yes |  |
| usedAt | Date |  |  |
| attempts | Number |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- user
- tokenHash — unique
- expiresAt — expires after 0s

## Announcement (`announcements`)

| Field | Type | Required | Notes |
|---|---|---|---|
| title | String | yes |  |
| body | String | yes |  |
| audience | String | yes | `everyone`, `signed_in`, `patients`, `doctors`, `organization_staff` |
| severity | String |  | `info`, `maintenance`, `important` |
| status | String |  | `draft`, `published`, `archived` |
| startsAt | Date |  |  |
| endsAt | Date |  |  |
| notifyUsers | Boolean |  |  |
| fanout.status | String |  | `not_requested`, `queued`, `done`, `cancelled` |
| fanout.recipients | Number |  |  |
| fanout.completedAt | Date |  |  |
| createdBy | ObjectId |  | → User |
| updatedBy | ObjectId |  | → User |
| publishedAt | Date |  |  |
| publishedBy | ObjectId |  | → User |
| archivedAt | Date |  |  |
| archivedBy | ObjectId |  | → User |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- status, audience, startsAt

## Appointment (`appointments`)

| Field | Type | Required | Notes |
|---|---|---|---|
| referenceCode | String | yes |  |
| patient | ObjectId | yes | → User |
| practitioner | ObjectId | yes | → User |
| practitionerProfile | ObjectId | yes | → PractitionerProfile |
| organization | ObjectId |  | → Organization |
| startAt | Date | yes |  |
| endAt | Date | yes |  |
| timezone | String | yes |  |
| mode | String | yes | `in_person`, `online` |
| status | String |  | `pending`, `confirmed`, `completed`, `cancelled`, `no_show` |
| slotHeld | Boolean |  |  |
| reason | String |  |  |
| symptomAssessment | ObjectId |  | → SymptomAssessment |
| feeMinor | Number |  |  |
| meetingDetails | String |  |  |
| consent | ObjectId |  | → Consent |
| confirmedAt | Date |  |  |
| completedAt | Date |  |  |
| cancellation.by | ObjectId |  | → User |
| cancellation.role | String |  | `patient`, `doctor`, `system` |
| cancellation.reason | String |  |  |
| cancellation.at | Date |  |  |
| history | array of objects |  |  |
| history[].status | String |  |  |
| history[].at | Date |  |  |
| history[].by | ObjectId |  | → User |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- referenceCode — unique
- practitioner, startAt — unique, partial: `{"slotHeld":true}`
- patient, startAt — unique, partial: `{"slotHeld":true}`
- patient, startAt (desc)
- practitioner, startAt (desc)
- organization, startAt
- status, startAt

## AuditLog (`auditlogs`)

| Field | Type | Required | Notes |
|---|---|---|---|
| actor | ObjectId |  | → User |
| actorRoles | array of String |  |  |
| organization | ObjectId |  | → Organization |
| action | String | yes |  |
| resourceType | String | yes |  |
| resourceId | String |  |  |
| subjectPatient | ObjectId |  | → User |
| outcome | String |  | `success`, `denied` |
| metadata | Mixed |  |  |
| ip | String |  |  |
| userAgent | String |  |  |
| requestId | String |  |  |
| createdAt | Date |  | immutable |

Indexes:

- actor
- organization, createdAt (desc)
- subjectPatient, createdAt (desc)
- resourceType, resourceId, createdAt (desc)
- action, createdAt (desc)
- createdAt (desc)

## Consent (`consents`)

| Field | Type | Required | Notes |
|---|---|---|---|
| patient | ObjectId | yes | → User |
| grantee | ObjectId | yes | → User |
| granteeProfile | ObjectId | yes | → PractitionerProfile |
| scopes | array of String |  |  |
| status | String |  | `active`, `revoked` |
| expiresAt | Date |  |  |
| appointment | ObjectId |  | → Appointment |
| grantedAt | Date |  |  |
| revokedAt | Date |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- patient, grantee — unique, partial: `{"status":"active"}`
- grantee, status

## Consultation (`consultations`)

| Field | Type | Required | Notes |
|---|---|---|---|
| appointment | ObjectId | yes | → Appointment |
| patient | ObjectId | yes | → User |
| practitioner | ObjectId | yes | → User |
| practitionerProfile | ObjectId | yes | → PractitionerProfile |
| organization | ObjectId |  | → Organization |
| chiefComplaint | String |  |  |
| history | String |  |  |
| examination | String |  |  |
| assessment | String |  |  |
| plan | String |  |  |
| advice | String |  |  |
| vitals | object |  |  |
| vitals.bpSystolic | Number |  |  |
| vitals.bpDiastolic | Number |  |  |
| vitals.pulse | Number |  |  |
| vitals.temperatureC | Number |  |  |
| vitals.respiratoryRate | Number |  |  |
| vitals.spo2 | Number |  |  |
| vitals.weightKg | Number |  |  |
| vitals.heightCm | Number |  |  |
| followUpDate | Date |  |  |
| status | String |  | `draft`, `finalized` |
| finalizedAt | Date |  |  |
| amendments | array of objects |  |  |
| amendments[].at | Date |  |  |
| amendments[].by | ObjectId |  | → User |
| amendments[].reason | String | yes |  |
| amendments[].previous | Mixed |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- appointment — unique
- patient, createdAt (desc)
- practitioner, createdAt (desc)

## DoctorAffiliation (`doctoraffiliations`)

| Field | Type | Required | Notes |
|---|---|---|---|
| organization | ObjectId | yes | → Organization |
| practitioner | ObjectId | yes | → User |
| practitionerProfile | ObjectId | yes | → PractitionerProfile |
| status | String | yes | `invited`, `requested`, `active`, `declined`, `ended` |
| isOpen | Boolean |  |  |
| initiatedBy | String | yes | `organization`, `practitioner` |
| department | String |  |  |
| title | String |  |  |
| message | String |  |  |
| startedAt | Date |  |  |
| endedAt | Date |  |  |
| endedBy | ObjectId |  | → User |
| history | array of objects |  |  |
| history[].status | String |  |  |
| history[].at | Date |  |  |
| history[].by | ObjectId |  | → User |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- organization, practitioner — unique, partial: `{"isOpen":true}`
- practitioner, status
- organization, status

## EmergencyContact (`emergencycontacts`)

| Field | Type | Required | Notes |
|---|---|---|---|
| name | String | yes |  |
| category | String | yes | `ambulance`, `police`, `fire`, `hospital`, `poison`, `mental_health`, `women_children`, `disaster`, `tourist`, `other` |
| phone | String | yes |  |
| alternatePhones | array of String |  |  |
| description | String |  |  |
| available24x7 | Boolean |  |  |
| coverage.scope | String |  | `national`, `province`, `district` |
| coverage.province | String |  |  |
| coverage.district | String |  |  |
| source.name | String |  |  |
| source.url | String |  |  |
| source.retrievedAt | Date |  |  |
| verificationStatus | String |  | `unverified`, `verified` |
| verificationNotes | String |  |  |
| verifiedAt | Date |  |  |
| verifiedBy | ObjectId |  | → User |
| lastCheckedAt | Date |  |  |
| displayOrder | Number |  |  |
| active | Boolean |  |  |
| isSeedData | Boolean |  |  |
| createdBy | ObjectId |  | → User |
| updatedBy | ObjectId |  | → User |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- active, coverage.scope, coverage.district

## Expense (`expenses`)

| Field | Type | Required | Notes |
|---|---|---|---|
| patient | ObjectId | yes | → User |
| category | String | yes | `medicines`, `consultation`, `hospital_visit`, `laboratory`, `imaging`, `procedure`, `admission`, `emergency`, `other` |
| amountMinor | Number | yes |  |
| currency | String |  | `NPR` |
| date | Date | yes |  |
| description | String |  |  |
| providerName | String |  |  |
| appointment | ObjectId |  | → Appointment |
| prescription | ObjectId |  | → Prescription |
| pharmacyOrder | ObjectId |  | → PharmacyOrder |
| medicine | ObjectId |  | → Medicine |
| receipt | ObjectId |  | → FileObject |
| source | String |  | `manual`, `pharmacy_order` |
| pharmacyRecordedAmountMinor | Number |  |  |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- patient, date (desc), createdAt (desc)
- patient, category, date (desc)
- patient, pharmacyOrder — unique, partial: `{"pharmacyOrder":{"$type":"objectId"}}`

## ExpenseBudget (`expensebudgets`)

| Field | Type | Required | Notes |
|---|---|---|---|
| patient | ObjectId | yes | → User |
| category | String |  | `medicines`, `consultation`, `hospital_visit`, `laboratory`, `imaging`, `procedure`, `admission`, `emergency`, `other`, `null` |
| period | String |  | `monthly`, `yearly` |
| limitMinor | Number | yes |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- patient, category, period — unique

## FileObject (`fileobjects`)

| Field | Type | Required | Notes |
|---|---|---|---|
| owner | ObjectId | yes | → User |
| organization | ObjectId |  | → Organization |
| purpose | String | yes | `medical_record`, `expense_receipt`, `practitioner_credential`, `organization_document`, `public_image` |
| storageKey | String | yes | hidden by default |
| originalName | String | yes |  |
| mimeType | String | yes |  |
| size | Number | yes |  |
| sha256 | String | yes |  |
| deletedAt | Date |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- owner
- storageKey — unique

## HealthArticle (`healtharticles`)

| Field | Type | Required | Notes |
|---|---|---|---|
| chainId | ObjectId | yes |  |
| version | Number | yes |  |
| status | String |  | `draft`, `published`, `superseded`, `archived` |
| slug | String | yes |  |
| language | String |  | `en`, `ne` |
| title | String | yes |  |
| summary | String | yes |  |
| topic | String | yes | `home_care`, `prevention`, `hygiene`, `nutrition`, `hydration`, `healthy_habits`, `first_aid`, `when_to_seek_care`, `warning_signs` |
| tags | array of String |  |  |
| audience | array of String |  |  |
| sections | array of objects |  |  |
| sections[].heading | String |  |  |
| sections[].body | String | yes |  |
| warnings | array of String |  |  |
| seekCare | array of String |  |  |
| sources | array of objects |  |  |
| sources[].name | String | yes |  |
| sources[].url | String |  |  |
| sources[].reference | String |  |  |
| sources[].date | Date |  |  |
| sources[].dateType | String |  | `published`, `reviewed`, `updated` |
| lastVerifiedOn | Date |  |  |
| contentHash | String | yes |  |
| review | object |  |  |
| review.outcome | String | yes | `approved`, `changes_requested` |
| review.reviewerName | String | yes |  |
| review.reviewerQualification | String | yes |  |
| review.reviewerRegistration | String | yes |  |
| review.reviewedOn | Date | yes |  |
| review.notes | String |  |  |
| review.contentHash | String | yes |  |
| review.recordedBy | ObjectId | yes | → User |
| review.recordedAt | Date | yes |  |
| publishChecklist.supportedBySources | Boolean |  |  |
| publishChecklist.noUnsupportedTreatments | Boolean |  |  |
| publishChecklist.homeCareDistinguished | Boolean |  |  |
| publishChecklist.confirmedBy | ObjectId |  | → User |
| publishChecklist.confirmedAt | Date |  |  |
| createdBy | ObjectId |  | → User |
| updatedBy | ObjectId |  | → User |
| publishedAt | Date |  |  |
| publishedBy | ObjectId |  | → User |
| supersededAt | Date |  |  |
| archivedAt | Date |  |  |
| archivedBy | ObjectId |  | → User |
| archiveReason | String |  |  |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- chainId, version — unique
- slug — unique, partial: `{"status":"published"}`
- chainId — unique, partial: `{"status":"draft"}`
- status, topic, publishedAt (desc)

## HospitalDetails (`hospitaldetails`)

| Field | Type | Required | Notes |
|---|---|---|---|
| organization | ObjectId | yes | → Organization |
| hospitalType | String |  | `government`, `private`, `community`, `teaching`, `nonprofit`, `other` |
| departments | array of objects |  |  |
| departments[].name | String | yes |  |
| departments[].description | String |  |  |
| departments[].phone | String |  |  |
| services | array of String |  |  |
| emergency.available | Boolean |  |  |
| emergency.is24x7 | Boolean |  |  |
| emergency.phone | String |  |  |
| emergency.notes | String |  |  |
| emergency.lastConfirmedAt | Date |  |  |
| totalBeds | Number |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- organization — unique
- services
- emergency.available

## InventoryItem (`inventoryitems`)

| Field | Type | Required | Notes |
|---|---|---|---|
| organization | ObjectId | yes | → Organization |
| medicine | ObjectId | yes | → Medicine |
| brandName | String |  |  |
| brandKey | String |  |  |
| unit | String |  | `tablet`, `capsule`, `strip`, `bottle`, `tube`, `vial`, `ampoule`, `sachet`, `inhaler`, `pack`, `unit` |
| packSize | String |  |  |
| priceMinor | Number |  |  |
| quantity | Number |  |  |
| lowStockThreshold | Number |  |  |
| batchNumber | String |  |  |
| expiresOn | Date |  |  |
| active | Boolean |  |  |
| lastStockUpdateAt | Date |  |  |
| priceUpdatedAt | Date |  |  |
| updatedBy | ObjectId |  | → User |
| medicineName | String | yes |  |
| medicineStatus | String |  |  |
| requiresPrescription | Boolean |  |  |
| controlled | Boolean |  |  |
| pharmacy.name | String |  |  |
| pharmacy.verified | Boolean |  |  |
| pharmacy.province | String |  |  |
| pharmacy.district | String |  |  |
| pharmacy.municipality | String |  |  |
| pharmacy.location | object |  |  |
| pharmacy.location.type | String |  | `Point` |
| pharmacy.location.coordinates | array of Number |  |  |
| pharmacy.homeDelivery | Boolean |  |  |
| pharmacy.is24x7 | Boolean |  |  |
| pharmacy.licenseExpiresOn | Date |  |  |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- organization, medicine, brandKey, unit — unique
- organization, medicineName
- medicine, pharmacy.verified, active
- pharmacy.location (2dsphere)

## Job (`jobs`)

| Field | Type | Required | Notes |
|---|---|---|---|
| type | String | yes |  |
| payload | Mixed |  |  |
| status | String |  | `queued`, `running`, `completed`, `failed`, `cancelled` |
| runAt | Date |  |  |
| attempts | Number |  |  |
| maxAttempts | Number |  |  |
| lastError | String |  |  |
| lockedAt | Date |  |  |
| lockedBy | String |  |  |
| completedAt | Date |  |  |
| dedupeKey | String |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- status, runAt
- dedupeKey — unique, partial: `{"dedupeKey":{"$type":"string"}}`
- completedAt — expires after 1209600s

## MedicalRecord (`medicalrecords`)

| Field | Type | Required | Notes |
|---|---|---|---|
| patient | ObjectId | yes | → User |
| title | String | yes |  |
| recordType | String |  | `lab_report`, `imaging`, `discharge_summary`, `prescription`, `vaccination`, `referral`, `other` |
| recordDate | Date |  |  |
| providerName | String |  |  |
| notes | String |  |  |
| file | ObjectId | yes | → FileObject |
| uploadedBy | ObjectId | yes | → User |
| deletedAt | Date |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- patient, deletedAt, recordDate (desc)
- file

## MedicationDose (`medicationdoses`)

| Field | Type | Required | Notes |
|---|---|---|---|
| schedule | ObjectId | yes | → MedicationSchedule |
| patient | ObjectId | yes | → User |
| scheduledFor | Date |  |  |
| at | Date | yes |  |
| status | String | yes | `due`, `taken`, `skipped`, `missed` |
| missAt | Date |  |  |
| takenAt | Date |  |  |
| recordedAt | Date |  |  |
| note | String |  |  |
| source | String | yes | `reminder`, `patient` |
| reminder.notificationId | ObjectId |  | → Notification |
| reminder.sentAt | Date |  |  |
| missedNotificationId | ObjectId |  | → Notification |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- schedule, scheduledFor — unique, partial: `{"scheduledFor":{"$type":"date"}}`
- patient, at (desc)
- schedule, at (desc)
- status, missAt

## MedicationSchedule (`medicationschedules`)

| Field | Type | Required | Notes |
|---|---|---|---|
| patient | ObjectId | yes | → User |
| prescription | ObjectId | yes | → Prescription |
| prescriptionChain | ObjectId | yes |  |
| itemIndex | Number | yes |  |
| medicine.name | String | yes |  |
| medicine.strength | String |  |  |
| medicine.form | String |  |  |
| medicine.route | String |  |  |
| instructions.dose | String | yes |  |
| instructions.frequency | String | yes |  |
| instructions.durationDays | Number |  |  |
| instructions.asNeeded | Boolean |  |  |
| instructions.quantity | String |  |  |
| instructions.text | String |  |  |
| instructions.prescriber | String |  |  |
| instructions.referenceCode | String |  |  |
| instructions.version | Number |  |  |
| instructions.issuedAt | Date |  |  |
| frequency.kind | String | yes |  |
| frequency.label | String |  |  |
| frequency.dosesPerDay | Number |  |  |
| frequency.everyDays | Number |  |  |
| frequency.daysPerWeek | Number |  |  |
| frequency.everyHours | Number |  |  |
| mode | String | yes | `scheduled`, `as_needed` |
| times | array of String |  |  |
| everyDays | Number |  |  |
| weekdays | array of Number |  |  |
| timezone | String | yes |  |
| startDate | String | yes |  |
| endDate | String |  |  |
| reminders | object |  |  |
| reminders.enabled | Boolean |  |  |
| reminders.push | Boolean |  |  |
| reminders.email | Boolean |  |  |
| reminders.missedDoseAlert | Boolean |  |  |
| reminders.graceMinutes | Number |  | `30`, `60`, `120`, `240` |
| status | String |  | `active`, `paused`, `completed`, `stopped` |
| pausedReason | String |  | `patient`, `prescription_updated`, `null` |
| stoppedReason | String |  | `patient`, `prescription_revoked`, `replaced`, `null` |
| statusChangedAt | Date |  |  |
| nextDoseAt | Date |  |  |
| confirmedAt | Date | yes |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- prescription, itemIndex — unique
- patient, status
- prescriptionChain, status
- status, nextDoseAt

## Medicine (`medicines`)

| Field | Type | Required | Notes |
|---|---|---|---|
| genericName | String | yes |  |
| brandNames | array of String |  |  |
| strength | String |  |  |
| form | String | yes | one of 18 values |
| route | String |  | `oral`, `topical`, `injection`, `inhalation`, `eye`, `ear`, `nasal`, `rectal`, `vaginal`, `other` |
| category | String |  |  |
| requiresPrescription | Boolean |  |  |
| controlled | Boolean |  |  |
| description | String |  |  |
| sources | array of objects |  |  |
| sources[].name | String | yes |  |
| sources[].url | String |  |  |
| sources[].publishedOrReviewedAt | Date |  |  |
| sources[].accessedAt | Date |  |  |
| status | String |  | `draft`, `published`, `archived` |
| identityKey | String | yes |  |
| suggestedBy.organization | ObjectId |  | → Organization |
| suggestedBy.user | ObjectId |  | → User |
| suggestedBy.note | String |  |  |
| suggestedBy.at | Date |  |  |
| publishedAt | Date |  |  |
| publishedBy | ObjectId |  | → User |
| createdBy | ObjectId |  | → User |
| updatedBy | ObjectId |  | → User |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- identityKey — unique
- status, genericName
- brandNames

## Membership (`memberships`)

| Field | Type | Required | Notes |
|---|---|---|---|
| user | ObjectId |  | → User |
| organization | ObjectId | yes | → Organization |
| organizationType | String | yes | `hospital`, `pharmacy` |
| role | String | yes |  |
| permissions | array of String |  |  |
| status | String |  | `invited`, `active`, `declined`, `removed` |
| isOwner | Boolean |  |  |
| title | String |  |  |
| invitedEmail | String |  |  |
| invitedBy | ObjectId |  | → User |
| invitedAt | Date |  |  |
| acceptedAt | Date |  |  |
| removedAt | Date |  |  |
| removedBy | ObjectId |  | → User |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- user, status
- organization, status
- user, organization — unique, partial: `{"status":"active"}`
- invitedEmail, organization — unique, partial: `{"status":"invited"}`

## Notification (`notifications`)

| Field | Type | Required | Notes |
|---|---|---|---|
| recipient | ObjectId | yes | → User |
| category | String | yes | `account`, `appointment`, `prescription`, `order`, `medication`, `affiliation`, `organization`, `announcement`, `expense` |
| type | String | yes |  |
| title | String | yes |  |
| body | String |  |  |
| link | String |  |  |
| sensitive | Boolean |  |  |
| preview.title | String |  |  |
| preview.body | String |  |  |
| readAt | Date |  |  |
| delivery.email | object |  |  |
| delivery.email.status | String |  | `not_requested`, `queued`, `sent`, `failed`, `skipped` |
| delivery.email.attempts | Number |  |  |
| delivery.email.lastError | String |  |  |
| delivery.email.sentAt | Date |  |  |
| delivery.push | object |  |  |
| delivery.push.status | String |  | `not_requested`, `queued`, `sent`, `failed`, `skipped` |
| delivery.push.attempts | Number |  |  |
| delivery.push.lastError | String |  |  |
| delivery.push.sentAt | Date |  |  |
| dedupeKey | String |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- recipient, createdAt (desc)
- recipient, readAt
- dedupeKey — unique, partial: `{"dedupeKey":{"$type":"string"}}`
- createdAt — expires after 31536000s

## Organization (`organizations`)

| Field | Type | Required | Notes |
|---|---|---|---|
| type | String | yes | `hospital`, `pharmacy` |
| name | String | yes |  |
| registrationNumber | String |  |  |
| registrationAuthority | String |  |  |
| description | String |  |  |
| contact.phone | String |  |  |
| contact.emergencyPhone | String |  |  |
| contact.email | String |  |  |
| contact.website | String |  |  |
| address | object |  |  |
| address.line1 | String |  |  |
| address.locality | String |  |  |
| address.ward | String |  |  |
| address.municipality | String |  |  |
| address.district | String |  |  |
| address.province | String |  |  |
| address.country | String |  |  |
| address.postalCode | String |  |  |
| location | object |  |  |
| location.type | String |  | `Point` |
| location.coordinates | array of Number |  |  |
| logo | ObjectId |  | → FileObject |
| photos | array of ObjectId |  |  |
| verificationDocuments | array of ObjectId |  |  |
| operatingHours | array of objects |  |  |
| operatingHours[].dayOfWeek | Number | yes |  |
| operatingHours[].open | String |  |  |
| operatingHours[].close | String |  |  |
| operatingHours[].closed | Boolean |  |  |
| is24x7 | Boolean |  |  |
| verificationStatus | String |  | `draft`, `pending`, `verified`, `rejected`, `suspended` |
| verificationNotes | String |  |  |
| submittedAt | Date |  |  |
| verifiedAt | Date |  |  |
| verifiedBy | ObjectId |  | → User |
| createdBy | ObjectId |  | → User |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- type, verificationStatus
- type, address.district
- location (2dsphere)
- name (text), address.municipality (text), address.district (text)

## PatientProfile (`patientprofiles`)

| Field | Type | Required | Notes |
|---|---|---|---|
| user | ObjectId | yes | → User |
| dateOfBirth | Date |  |  |
| sex | String |  | `female`, `male`, `other`, `prefer_not_to_say` |
| bloodGroup | String |  | `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`, `unknown` |
| address | object |  |  |
| address.line1 | String |  |  |
| address.locality | String |  |  |
| address.ward | String |  |  |
| address.municipality | String |  |  |
| address.district | String |  |  |
| address.province | String |  |  |
| address.country | String |  |  |
| address.postalCode | String |  |  |
| emergencyContacts | array of objects |  |  |
| emergencyContacts[].name | String | yes |  |
| emergencyContacts[].relationship | String |  |  |
| emergencyContacts[].phone | String | yes |  |
| allergies | array of objects |  |  |
| allergies[].substance | String | yes |  |
| allergies[].reaction | String |  |  |
| allergies[].severity | String |  | `mild`, `moderate`, `severe`, `unknown` |
| allergies[].notedAt | Date |  |  |
| conditions | array of objects |  |  |
| conditions[].name | String | yes |  |
| conditions[].status | String |  | `active`, `managed`, `resolved` |
| conditions[].since | Date |  |  |
| conditions[].notes | String |  |  |
| currentMedications | array of objects |  |  |
| currentMedications[].name | String | yes |  |
| currentMedications[].dose | String |  |  |
| currentMedications[].frequency | String |  |  |
| currentMedications[].startedOn | Date |  |  |
| currentMedications[].notes | String |  |  |
| pastHistory | array of objects |  |  |
| pastHistory[].type | String |  | `surgery`, `hospitalization`, `vaccination`, `other` |
| pastHistory[].description | String | yes |  |
| pastHistory[].date | Date |  |  |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- user — unique

## PharmacyDetails (`pharmacydetails`)

| Field | Type | Required | Notes |
|---|---|---|---|
| organization | ObjectId | yes | → Organization |
| licenseNumber | String |  |  |
| licenseAuthority | String |  |  |
| licenseExpiresOn | Date |  |  |
| ownerName | String |  |  |
| responsiblePharmacist.name | String |  |  |
| responsiblePharmacist.registrationNumber | String |  |  |
| responsiblePharmacist.phone | String |  |  |
| homeDelivery | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- organization — unique

## PharmacyOrder (`pharmacyorders`)

| Field | Type | Required | Notes |
|---|---|---|---|
| referenceCode | String | yes |  |
| patient | ObjectId | yes | → User |
| pharmacy | ObjectId | yes | → Organization |
| prescription | ObjectId |  | → Prescription |
| status | String |  | `requested`, `quoted`, `confirmed`, `preparing`, `ready`, `dispensed`, `cancelled`, `rejected`, `expired` |
| fulfilment | String |  | `pickup`, `delivery` |
| deliveryAddress | object |  |  |
| deliveryAddress.line1 | String |  |  |
| deliveryAddress.locality | String |  |  |
| deliveryAddress.ward | String |  |  |
| deliveryAddress.municipality | String |  |  |
| deliveryAddress.district | String |  |  |
| deliveryAddress.province | String |  |  |
| deliveryAddress.country | String |  |  |
| deliveryAddress.postalCode | String |  |  |
| contactPhone | String |  |  |
| patientNote | String |  |  |
| requestedItems | array of objects |  |  |
| requestedItems[].inventoryItem | ObjectId | yes | → InventoryItem |
| requestedItems[].medicine | ObjectId | yes | → Medicine |
| requestedItems[].name | String | yes |  |
| requestedItems[].quantity | Number | yes |  |
| lines | array of objects |  |  |
| lines[].inventoryItem | ObjectId | yes | → InventoryItem |
| lines[].medicine | ObjectId | yes | → Medicine |
| lines[].name | String | yes |  |
| lines[].brandName | String |  |  |
| lines[].unit | String |  |  |
| lines[].quantity | Number | yes |  |
| lines[].unitPriceMinor | Number | yes |  |
| lines[].lineTotalMinor | Number | yes |  |
| lines[].requiresPrescription | Boolean |  |  |
| lines[].prescriptionLine | Number |  |  |
| unavailable | array of objects |  |  |
| unavailable[].prescriptionLine | Number |  |  |
| unavailable[].name | String |  |  |
| unavailable[].note | String |  |  |
| subtotalMinor | Number |  |  |
| deliveryFeeMinor | Number |  |  |
| totalMinor | Number |  |  |
| pharmacyNote | String |  |  |
| quotedAt | Date |  |  |
| quotedBy | ObjectId |  | → User |
| quoteExpiresAt | Date |  |  |
| confirmedAt | Date |  |  |
| preparingAt | Date |  |  |
| readyAt | Date |  |  |
| dispensingStartedAt | Date |  |  |
| dispensedAt | Date |  |  |
| dispensedBy | ObjectId |  | → User |
| dispensedByName | String |  |  |
| amountPaidMinor | Number |  |  |
| cancelledAt | Date |  |  |
| cancelReason | String |  |  |
| rejectedAt | Date |  |  |
| rejectReason | String |  |  |
| expiredAt | Date |  |  |
| history | array of objects |  |  |
| history[].status | String |  |  |
| history[].at | Date |  |  |
| history[].by | ObjectId |  | → User |
| history[].note | String |  |  |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- referenceCode — unique
- patient, createdAt (desc)
- pharmacy, status, createdAt (desc)
- prescription, status
- status, quoteExpiresAt

## PractitionerProfile (`practitionerprofiles`)

| Field | Type | Required | Notes |
|---|---|---|---|
| user | ObjectId | yes | → User |
| displayName | String | yes |  |
| title | String |  |  |
| licenseNumber | String | yes |  |
| licenseCouncil | String |  |  |
| specialization | String | yes |  |
| qualifications | array of objects |  |  |
| qualifications[].degree | String | yes |  |
| qualifications[].institution | String |  |  |
| qualifications[].year | Number |  |  |
| experienceYears | Number |  |  |
| bio | String |  |  |
| languages | array of String |  |  |
| consultationFeeMinor | Number |  |  |
| consultationModes | array of String |  |  |
| practiceAddress | object |  |  |
| practiceAddress.line1 | String |  |  |
| practiceAddress.locality | String |  |  |
| practiceAddress.ward | String |  |  |
| practiceAddress.municipality | String |  |  |
| practiceAddress.district | String |  |  |
| practiceAddress.province | String |  |  |
| practiceAddress.country | String |  |  |
| practiceAddress.postalCode | String |  |  |
| practiceLocation | object |  |  |
| practiceLocation.type | String |  | `Point` |
| practiceLocation.coordinates | array of Number |  |  |
| contactPhone | String |  |  |
| photo | ObjectId |  | → FileObject |
| credentialDocuments | array of ObjectId |  |  |
| availability | array of objects |  |  |
| availability[].dayOfWeek | Number | yes |  |
| availability[].startTime | String | yes |  |
| availability[].endTime | String | yes |  |
| availability[].slotMinutes | Number |  |  |
| availability[].mode | String |  | `in_person`, `online` |
| availability[].organization | ObjectId |  | → Organization |
| timeOff | array of objects |  |  |
| timeOff[].from | Date | yes |  |
| timeOff[].to | Date | yes |  |
| timeOff[].reason | String |  |  |
| verificationStatus | String |  | `draft`, `pending`, `verified`, `rejected`, `suspended` |
| verificationNotes | String |  |  |
| submittedAt | Date |  |  |
| verifiedAt | Date |  |  |
| verifiedBy | ObjectId |  | → User |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- user — unique
- verificationStatus, specialization
- practiceAddress.district, verificationStatus
- displayName (text), specialization (text), bio (text)
- licenseCouncil, licenseNumber — unique, partial: `{"verificationStatus":"verified"}`
- practiceLocation (2dsphere)

## Prescription (`prescriptions`)

| Field | Type | Required | Notes |
|---|---|---|---|
| referenceCode | String | yes |  |
| chainId | ObjectId | yes |  |
| version | Number | yes |  |
| previousVersion | ObjectId |  | → Prescription |
| status | String |  | `active`, `superseded`, `revoked` |
| patient | ObjectId | yes | → User |
| practitioner | ObjectId | yes | → User |
| practitionerProfile | ObjectId | yes | → PractitionerProfile |
| appointment | ObjectId | yes | → Appointment |
| organization | ObjectId |  | → Organization |
| items | array of objects |  |  |
| items[].name | String | yes |  |
| items[].strength | String |  |  |
| items[].form | String |  |  |
| items[].dose | String | yes |  |
| items[].route | String |  |  |
| items[].frequency | String | yes |  |
| items[].durationDays | Number |  |  |
| items[].asNeeded | Boolean |  |  |
| items[].quantity | String |  |  |
| items[].instructions | String |  |  |
| notes | String |  |  |
| issuedAt | Date | yes |  |
| validUntil | Date | yes |  |
| amendReason | String |  |  |
| acknowledgedWarnings | array of objects |  |  |
| acknowledgedWarnings[].code | String |  |  |
| acknowledgedWarnings[].message | String |  |  |
| attestation.statement | String | yes |  |
| attestation.attestedAt | Date | yes |  |
| attestation.practitionerName | String | yes |  |
| attestation.licenseCouncil | String |  |  |
| attestation.licenseNumber | String | yes |  |
| attestation.contentHash | String | yes |  |
| revokedAt | Date |  |  |
| revokedReason | String |  |  |
| supersededAt | Date |  |  |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- chainId, version — unique
- referenceCode, version — unique
- patient, issuedAt (desc)
- practitioner, issuedAt (desc)
- appointment

## PushSubscription (`pushsubscriptions`)

| Field | Type | Required | Notes |
|---|---|---|---|
| user | ObjectId | yes | → User |
| endpoint | String | yes |  |
| keys.p256dh | String | yes |  |
| keys.auth | String | yes |  |
| userAgent | String |  |  |
| lastSuccessAt | Date |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- user
- endpoint — unique

## RateLimitCounter (`ratelimitcounters`)

| Field | Type | Required | Notes |
|---|---|---|---|
| hits | Number | yes |  |
| resetAt | Date | yes |  |

Indexes:

- resetAt — expires after 0s

## RulesetReview (`rulesetreviews`)

| Field | Type | Required | Notes |
|---|---|---|---|
| version | String | yes |  |
| outcome | String | yes | `approved`, `changes_requested` |
| reviewerName | String | yes |  |
| reviewerQualification | String |  |  |
| reviewerRegistration | String | yes |  |
| reviewedAt | Date | yes |  |
| notes | String |  |  |
| recordedBy | ObjectId | yes | → User |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- version, createdAt (desc)

## Session (`sessions`)

| Field | Type | Required | Notes |
|---|---|---|---|
| user | ObjectId | yes | → User |
| refreshTokenHash | String | yes | hidden by default |
| previousTokenHash | String |  | hidden by default |
| rotatedAt | Date |  |  |
| userAgent | String |  |  |
| ip | String |  |  |
| lastUsedAt | Date |  |  |
| expiresAt | Date | yes |  |
| revokedAt | Date |  |  |
| revokedReason | String |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- user
- expiresAt — expires after 0s

## SitePage (`sitepages`)

| Field | Type | Required | Notes |
|---|---|---|---|
| slug | String | yes | `about`, `how-it-works`, `contact`, `privacy`, `terms` |
| published | object | yes |  |
| published.title | String | yes |  |
| published.intro | String |  |  |
| published.body | String | yes |  |
| published.version | Number | yes |  |
| published.publishedAt | Date | yes |  |
| published.publishedBy | ObjectId |  | → User |
| draft | object |  |  |
| draft.title | String | yes |  |
| draft.intro | String |  |  |
| draft.body | String | yes |  |
| draftUpdatedAt | Date |  |  |
| draftUpdatedBy | ObjectId |  | → User |
| legalReviewRequired | Boolean |  |  |
| legalReview | object |  |  |
| legalReview.version | Number | yes |  |
| legalReview.reviewerName | String | yes |  |
| legalReview.reviewedOn | Date | yes |  |
| legalReview.notes | String |  |  |
| legalReview.recordedBy | ObjectId |  | → User |
| legalReview.recordedAt | Date | yes |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- slug — unique

## SitePageRevision (`sitepagerevisions`)

| Field | Type | Required | Notes |
|---|---|---|---|
| slug | String | yes | `about`, `how-it-works`, `contact`, `privacy`, `terms` |
| version | Number | yes |  |
| title | String | yes |  |
| intro | String |  |  |
| body | String | yes |  |
| publishedAt | Date | yes |  |
| publishedBy | ObjectId |  | → User |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- slug, version (desc) — unique

## SiteSettings (`sitesettings`)

| Field | Type | Required | Notes |
|---|---|---|---|
| contactEmail | String |  |  |
| contactNote | String |  |  |
| updatedBy | ObjectId |  | → User |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

## Specialization (`specializations`)

| Field | Type | Required | Notes |
|---|---|---|---|
| name | String | yes | immutable |
| nameKey | String | yes | immutable |
| active | Boolean |  |  |
| sortOrder | Number |  |  |
| createdBy | ObjectId |  | → User |
| retiredAt | Date |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- nameKey — unique
- active, sortOrder, name

## StockMovement (`stockmovements`)

| Field | Type | Required | Notes |
|---|---|---|---|
| organization | ObjectId | yes | → Organization |
| item | ObjectId | yes | → InventoryItem |
| medicine | ObjectId | yes | → Medicine |
| type | String | yes | `initial`, `restock`, `adjustment`, `damaged`, `expired`, `returned`, `dispensed` |
| change | Number | yes |  |
| quantityAfter | Number | yes |  |
| reason | String |  |  |
| batchNumber | String |  |  |
| order | ObjectId |  | → PharmacyOrder |
| actor | ObjectId |  | → User |
| createdAt | Date |  | immutable |

Indexes:

- organization, createdAt (desc)
- item, createdAt (desc)
- organization, type, createdAt (desc)

## SymptomAssessment (`symptomassessments`)

| Field | Type | Required | Notes |
|---|---|---|---|
| user | ObjectId | yes | → User |
| subject | String |  | `self`, `other` |
| inputs.symptoms | array of String |  |  |
| inputs.redFlags | array of String |  |  |
| inputs.freeText | String |  |  |
| inputs.ageYears | Number |  |  |
| inputs.ageMonths | Number |  |  |
| inputs.sex | String |  |  |
| inputs.pregnant | Boolean |  |  |
| inputs.durationDays | Number |  |  |
| inputs.severity | String |  |  |
| level | String | yes | `emergency`, `urgent`, `soon`, `self_care` |
| result | Mixed | yes |  |
| ruleSetVersion | String | yes |  |
| clinicallyReviewed | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- user, createdAt (desc)

## User (`users`)

| Field | Type | Required | Notes |
|---|---|---|---|
| name | String | yes |  |
| email | String | yes |  |
| phone | String |  |  |
| passwordHash | String | yes | hidden by default |
| roles | array of String |  |  |
| status | String |  | `active`, `suspended`, `deactivated` |
| statusReason | String |  |  |
| emailVerified | Boolean |  |  |
| emailVerifiedAt | Date |  |  |
| passwordChangedAt | Date |  |  |
| failedLoginAttempts | Number |  | hidden by default |
| lockUntil | Date |  | hidden by default |
| lastLoginAt | Date |  |  |
| mfaEnabled | Boolean |  |  |
| mfaEnabledAt | Date |  |  |
| mfaSecret | String |  | hidden by default |
| mfaPendingSecret | String |  | hidden by default |
| mfaPendingAt | Date |  | hidden by default |
| mfaLastStep | Number |  | hidden by default |
| mfaRecoveryCodes | array of String |  | hidden by default |
| timezone | String |  |  |
| locale | String |  |  |
| notificationPreferences | object |  |  |
| notificationPreferences.email | Boolean |  |  |
| notificationPreferences.push | Boolean |  |  |
| notificationPreferences.sms | Boolean |  |  |
| notificationPreferences.appointmentReminders | Boolean |  |  |
| notificationPreferences.medicationReminders | Boolean |  |  |
| notificationPreferences.orderUpdates | Boolean |  |  |
| notificationPreferences.announcements | Boolean |  |  |
| notificationPreferences.showDetailsInNotifications | Boolean |  |  |
| acceptedTermsAt | Date |  |  |
| isSeedData | Boolean |  |  |
| createdAt | Date |  | immutable |
| updatedAt | Date |  |  |

Indexes:

- email — unique
- status
- roles, status
- name (text), email (text)

## WorkerHeartbeat (`workerheartbeats`)

| Field | Type | Required | Notes |
|---|---|---|---|
| workerId | String | yes |  |
| hostname | String |  |  |
| pid | Number |  |  |
| startedAt | Date |  |  |
| lastTickAt | Date | yes |  |

Indexes:

- workerId — unique
- lastTickAt — expires after 86400s
