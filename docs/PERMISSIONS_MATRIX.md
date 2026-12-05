# Permissions

Enforced in `server/permissions.ts`, `server/workflow-rules.ts` and the services. The screens only mirror them. A role is
held per project, and several people can hold the same role.

## Who sees what

| | Project Manager | Architect | Structural, MEP | Contractor |
| --- | --- | --- | --- | --- |
| Work items | All in the project | All in the project | Own discipline, items with them, shared references, and drawings their work waits for | Drawings issued to them, their own tasks |
| Drafts and review comments | Yes | Yes | Own discipline or involved | Never |
| Revisions of other disciplines | Yes | Yes | Shared with them, or approved | Those issued to them, superseded ones marked |
| Files | All | All | As revisions | The stamped copy, not the original |
| Design status while a drawing is revised | Yes | Yes | Yes | Shown as issued, with a stop notice if on hold |
| Site queries | All | All | For them or their discipline | Their own |
| Meetings | All | All | Agenda, notes, all actions | Date and their own actions |

## Who may do what

| | PM | Architect | Structural, MEP | Contractor |
| --- | --- | --- | --- | --- |
| Create, assign, change deadlines, hold, cancel, follow up | Yes | | | |
| Import a register | Yes | | | |
| Upload a revision | Only to unsent drafts | Own work | Own work | |
| Submit for review | | Own work | Own work | |
| Technical approval, request correction | | Yes | Only if policy adds them | |
| PM sign-off | Yes | | | |
| Share a reference | Yes | Yes | Own work | |
| Issue a transmittal | Yes | Yes | | |
| Acknowledge | Own | Own | Own | Own |
| Execution, progress, site photographs | Photographs | | | Yes |
| Raise a site query | Yes | Yes | Yes | Yes |
| Authorise a new revision, stop use on site | Yes | Yes | | |
| Change dependencies | Yes | Yes | | |
| Manage meetings, settings, automation, audit log | Yes | | | |
| Business impact | Yes | Yes | | |
| Reports | All 12 | All 12 | 8 | Transmittals, queries, own actions |

There is no bulk approval.
