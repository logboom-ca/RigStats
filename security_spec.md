# RigStats Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Verified Authentication Gate**: All reads and writes to household data require `request.auth != null && request.auth.token.email_verified == true`.
2. **Invite-Only Household Access**:
   - The primary household garage (`/garages/household-main`) can only be bootstrapped by the verified owner email (`f.michaelsweet@gmail.com`).
   - Only current `memberUids` or verified users whose lowercase email appears in the owner-managed `allowedEmails` list (max 10) can read `/garages/household-main` or self-join `memberUids`.
   - Random signed-in Google accounts are denied read and join access.
3. **Master Gate Relational Sync (Instant Revocation)**:
   - Every single-document `get`, `create`, `update`, and `delete` on `/vehicles`, `/expenses`, and `/trips` validates live membership against the parent `/garages/{garageId}` document via `get()`.
   - Revoking a member from `/garages/{garageId}` immediately blocks all sub-resource operations before batch `memberUids` cleanup even finishes.
   - `allow list` never invokes `get()`/`exists()` and strictly checks `request.auth.uid in resource.data.memberUids` (Pillar 8 Cost-Optimization).
4. **Cross-Garage & Cross-Vehicle Reference Integrity**:
   - Every `vehicle` created must inherit the exact `memberUids` and `ownerId` from its parent garage.
   - Every `expense` and `trip` must reference an existing `vehicle` belonging to the **same** `garageId`.
   - Every `expense.tripId` is only permitted on `fuel` or `operating` entries and must reference an existing `trip` belonging to the **same** `garageId` and **same** `vehicleId`.
5. **Tiered Destructive Permissions**:
   - Only the garage owner can rename the garage, manage `allowedEmails` / `memberUids`, delete the garage, or permanently delete a vehicle.
   - Expenses can be deleted by the submitting driver (`submittedByUid == request.auth.uid`) or the garage owner.
6. **PII Isolation & Profile Integrity**:
   - `/users/{userId}` is strictly private to `request.auth.uid == userId`, `allow list: if false`, verifies `email.lower() == request.auth.token.email.lower()`, and verifies `activeGarageId` belongs to a garage the user is a verified member of.
7. **Immutable Audit Fields & Temporal Integrity**:
   - `ownerId`, `garageId`, `submittedByUid`, and `createdAt` cannot be modified after creation.
   - `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
8. **Strict Schema Enforcement**:
   - Every write passes a standalone `isValid[Entity]` helper validating exact key allowlists (`hasAll`/`hasOnly`), data types, string length caps, numeric ranges, paired GPS coordinates, strict 24-hour time (`^([01][0-9]|2[0-3]):[0-5][0-9]$`), chronological trip bounds (`endDate >= startDate`, `endOdometer >= startOdometer`), and ID regexes (`^[a-zA-Z0-9_\-]+$`).

## 2. Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Uninvited Stranger Garage Join**: A verified Google user not in `allowedEmails` attempts `get` or `update` (self-join) on `/garages/household-main`.
2. **Garage Squatting Before Bootstrap**: A non-owner verified user attempts to `create` `/garages/household-main`.
3. **Revoked Member Write/Delete**: A user removed from `/garages/household-main.memberUids` attempts to update or delete an expense/vehicle before batch sync strips their stale UID from the document.
4. **Cross-Garage Vehicle Injection**: A member of Garage B creates an expense referencing a `vehicleId` that belongs to Garage A.
5. **Cross-Vehicle / Invalid-Type Trip Injection**: Linking a `maintenance` expense to a `tripId`, or linking a `fuel` expense to a `tripId` belonging to a different vehicle or garage.
6. **Member List Poisoning on Create**: Creating an expense with `memberUids: [request.auth.uid]` (omitting the garage owner or other household members) instead of matching the parent garage's `memberUids`.
7. **Unauthorized Vehicle Deletion**: A non-owner household member attempts to delete a shared vehicle from `/vehicles/{vehicleId}`.
8. **Cross-Driver Expense Deletion**: A non-owner household member attempts to delete an expense created by another driver (`submittedByUid != request.auth.uid`).
9. **Unverified Email Read/Write**: An account with `email_verified == false` attempts to read `/expenses` or write a document.
10. **Shadow Field & Value Poisoning**: Creating or updating an expense with an extra key (`isAdmin: true`), invalid time (`29:99`), unpaired `latitude` without `longitude`, or negative `totalCost`.
11. **User Profile Email Spoofing**: Writing `/users/{uid}` with an `email` that does not match `request.auth.token.email` or an `activeGarageId` the user is not a member of.
12. **Inverted Trip Bounds & Payload Overflow**: Creating a trip with `endDate < startDate`, `endOdometer < startOdometer`, `notes` > 500 chars, or ID > 128 chars / containing `../`.
