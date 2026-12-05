# Product requirements

Sources: the owner's brief and three documents supplied with it (workflow diagram PDF, process presentation, process
description). This file states what the product must do. `ACCEPTANCE_TESTS.md` shows how each point is proven.

## The problem

Around 100 to 500 drawings move between a Project Manager, Architect, Structural Consultant, MEP team and Contractor at
the same time. The work itself is not the bottleneck. The waiting between people is, because nobody can see it. The goal
is to reduce the time a drawing spends waiting between stages.

## What must be true

1. **Every drawing shows** its owner, how long they have had it, what it holds up, its deadline and the next action.
2. **Receipt is confirmed.** Assignments, references and issued drawings need an acknowledgement.
3. **Follow-up is automatic.** Not acknowledged after 24 hours, two days before a deadline, on the day, when overdue, and
   when a review takes too long. Each reminder is sent once. The Project Manager is told when it is not enough.
4. **The Architect gives the technical approval.** Project policy can add approvals, never replace this one.
5. **Approval locks the revision.** It is never edited, replaced or deleted. A change is always a new revision, authorised
   by the Project Manager or Architect.
6. **Only the current controlled copy is built from.** It carries a stamp and QR code. The old revision is superseded when
   the new one is issued, not before. Building can be stopped at any time.
7. **The contractor sees only what was issued to them**, never drafts, comments or other people's files.
8. **Dependencies** show which drawing blocks which. Loops are impossible.
9. **Existing Excel registers** can be imported with the client's own drawing numbers.
10. **Reports and the meeting agenda** come from live data in seconds.
11. **The assistant** answers from authorised project data, with links. It cannot change anything. Everything works
    without it.
12. **Every important action is recorded** with person, time and reason.
13. It works on any device with a current browser, and for people who have never used construction software.

## Entry

The address opens a public front page: what the platform does, how it works, about, contact. "Log in" leads to a choice
of five sample accounts. This replaced the brief's automatic entry at the owner's request.

## Not part of this release

Accounting, procurement, payroll, inventory, billing, BIM modelling, native display of DWG, RVT or IFC, critical-path
scheduling, SMS and WhatsApp delivery, legal digital signatures.
