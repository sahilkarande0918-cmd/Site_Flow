# Workflow rules

Mirrors `server/workflow-rules.ts`. Change both together.

## Steps of a drawing

| Action | From | Who | To |
| --- | --- | --- | --- |
| Assign | Draft | Project Manager | Awaiting acknowledgement |
| Acknowledge | Awaiting acknowledgement | Responsible person | Assigned, not started |
| Start, or upload | Assigned | Responsible person | In progress |
| Request information | Assigned, In progress, Changes requested | Responsible person | Waiting for information, with the person asked |
| Provide information | Waiting for information | Person asked, Project Manager | Back to the earlier stage |
| Submit | Assigned, In progress, Changes requested | Responsible person, with a new file | Awaiting review, or Resubmitted after a correction |
| Start review | Awaiting review, Resubmitted | Architect | Under review |
| Request correction | Any review stage | Approver | Changes requested, with the open comments |
| Approve | Any review stage | Approver | Ready to issue, or the next required approval |
| PM sign-off | Final, locked | Project Manager, if the policy asks for it | Awaiting issue |
| Issue | Awaiting issue | Project Manager or Architect, by transmittal | Issued to site |
| Start execution | Issued | Contractor, after acknowledging | Execution in progress |
| Complete | Execution | Contractor | Completed |
| Hold, resume, cancel | Before approval | Project Manager, with a reason | On hold, back, Cancelled |

Assigning work to yourself needs no acknowledgement. Coordination tasks have no drawing: assigned, acknowledged, in
progress, completed.

## Approval

- Technical approval: an Architect. In an independent review, the named reviewer, who must not be the preparer. If that
  reviewer is not an Architect, an Architect approves as well.
- Policy can add approval by the Structural Consultant or MEP Engineer, and a sign-off by the Project Manager.
- The revision locks when the last technical approval is in. The status "Approved, more sign-offs due" means one is
  missing.

## Revisions

Numbers run R0, R1, R2. A submitted revision is never changed. After a correction request the next number is created. An
unsubmitted draft can be replaced, and the earlier file stays on record. The same file cannot be uploaded twice to one
drawing. The same file on another drawing needs a confirmation.

Draft, under review, changes requested, approved, current (issued), superseded (a newer one was issued).

## Changing an approved drawing

1. Anyone who can open it asks for a new revision, directly or with a site query.
2. The Project Manager or Architect authorises or declines, with a note.
3. A new draft opens for the responsible person. The approved revision stays current.
4. If chosen, building from it is stopped and everyone holding it is told.
5. The new revision goes through the normal path. When it is issued, the old one becomes superseded.

## Dependencies

A drawing is blocked while a drawing it needs is neither shared as a reference nor approved. Blocked work is shown, not
forbidden, because preparation can often start early.

## Reminders, standard values

| When | Told |
| --- | --- |
| Not acknowledged after 24 h | The person. After 48 h also the Project Manager |
| 2 working days before the deadline, and on the day | The person |
| 1, 3 and 7 days overdue | The person and the Project Manager |
| Review open for 48 h | The reviewer. After 96 h also the Project Manager |
| Reference or issued drawing not acknowledged after 24 h | The recipient. For issued drawings after 48 h also the sender |
| 24 h before a meeting | Everyone, with the agenda |

All values can be changed in Settings and apply to open work at once.

## Risk score

The sum of visible points, at most 100: each day overdue (6, up to 7 days), each drawing waiting for it (8, up to 6),
not acknowledged in time (8), review too long (5), high priority (8) or critical (12), deadline within two days (6), each
open site query (10, up to 2). 25 is high, 50 is critical. Weights are set in Settings.

## Site queries

Open, assigned, under investigation, response submitted, resolution accepted, closed. A query about a drawing goes to its
responsible consultant at once. The person who raised it, or the Project Manager, accepts or returns the answer.
