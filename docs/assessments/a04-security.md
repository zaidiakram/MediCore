# A04 - Clinical data security

## What is implemented
| Requirement | How |
|---|---|
| Authentication | `POST /api/v1/auth/login` -> 15 min JWT access token (HS256). Passwords stored as bcrypt hashes. |
| Secure sessions | Refresh token in an httpOnly, SameSite=Strict cookie. Only its SHA-256 hash is stored. Rotated on every use. |
| Revocation | Logout revokes the whole login family. Reusing an old refresh token revokes the family and writes `REFRESH_TOKEN_REUSE` to the audit log. |
| Brute-force protection | 10 failed logins per 15 minutes per IP -> 429. Unknown emails take the same time as wrong passwords. |
| Least-privilege RBAC | `requireRole(...)` middleware; admin and receptionist get demographics only, never clinical data. |
| Record-level authorization | `access.policy.js` checks the relationship: own record, treating doctor, department nurse, lab order, billable patient. |
| Consent checks | Doctor and nurse access requires an active `treatment` consent. Revoking consent removes access immediately. |
| IDOR protection | Every `/patients/:id` request runs the policy; changing the id in the URL does not give access. |
| Audit logging | LOGIN_SUCCESS, LOGIN_FAILED, VIEW, ACCESS_DENIED, REFRESH_TOKEN_REUSE. Audit is written before data is returned (fail closed). Table is append-only. |

## Access matrix
| Role | Patient record scope |
|---|---|
| patient | full, own record only |
| doctor | full, own patients with treatment consent |
| nurse | full, own department patients with treatment consent |
| lab_technician | lab (name, MRN, DOB, gender) when a lab order exists |
| billing_officer | billing (name, MRN) when billable |
| receptionist / admin | demographics only |

## Tests
`backend/tests/auth.test.js` covers success, wrong password, invalid input, brute force, tampered token,
refresh rotation and reuse, logout, every row of the access matrix, IDOR, consent revocation and audit writes.