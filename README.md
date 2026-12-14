# Nextunit

[Try the interactive demo](https://codedvibesx.github.io/nextunit/)

Which New York restaurant groups might be adding a location? Nextunit compares public filings with existing locations so a sales rep can inspect the evidence before contacting an operator.

## Try it in one minute

1. Pick a lead and compare the new address with existing locations on the map.
2. Inspect the linked records. Reject a weak match and see how the queue and export change.
3. Undo the correction. Open the review queue and inspect an uncertain match before deciding whether it belongs in the export.

This independent work sample uses a fixed December 13, 2026 snapshot. It does not represent Nara or any listed restaurant. No message is sent. The HubSpot export is a CSV, with no connection to a live CRM. Use fictional names when testing the rep field. Edits are local to the browser.

## Run and test

Serve the repository root with `python -m http.server 8080 --bind 127.0.0.1` and visit `http://127.0.0.1:8080/`. Run `node web/selftest.mjs` with Node 24 to test the sample and corrections. No package install is needed.

The browser reads the prepared model in `data/out/model.json`. Source links and snapshot dates are in the model metadata. The repository includes the matching and scoring logic, browser interface and tests. It omits raw government downloads. The snapshot is for inspection and replay, not a live feed.

## Read the list

The Dec 13, 2026 snapshot contains 1,074 state applications for food and drink businesses, including corporate dining. Of those, 131 became candidate filings, 31 merged as duplicates, 150 matched an existing site and 762 had no link. Another 54 filings came from the city list alone. The 185 filings form 162 candidate accounts.

The list has 52 leads covering 67 filings. Of those leads, 25 have a verified link and 27 have a probable link. The other 110 accounts need review.

* **Verified link.** Verified here means one thing: the same legal entity appears on two state license records. A joint applicant can supply the link. Check which company appears on both records.
* **Probable link.** Both company names share a distinctive term or a common brand, or a named manager appears on both records. A hired manager can run places for different companies. Check the records before treating them as one operator.
* **Name match only.** The trade name matches, but the company evidence is missing or unrelated. These accounts stay in review until a rep accepts them. Acceptance leaves the evidence tier unchanged.
* **Missing date.** A filing without a date or a second source goes to review when it is the newest filing. That rule can also apply to a verified match.
* **Nearby evidence.** A filing supported only by nearby addresses needs review. Those addresses add no points for link strength or size.
* **Prior inspection.** A recent inspection before the application can mean the business is already there. The rep can accept any account in review. Inspection warnings remain visible after acceptance.

Select an account to inspect the dates and source records. Reject an unrelated location or filing to recalculate the evidence, score, brief, draft and export. Undo restores the previous evidence. The browser keeps corrections and the rep field locally. Download corrections for a separate copy. Save draft edits before reloading the page.

The page exports one row per lead after corrections. Review and rejected accounts stay out. Use `nextunit_key` to match existing rows and `nextunit_operator_group` to see the trade name and location count. HubSpot column "Company owner" is the rep who works the account. 
## Known limits

A matching licensee does not prove expansion. An existing tenant, a relocation or a shared building can mislead a reviewer. A group's label can be more conservative than the evidence for an individual filing, including the Sodexo example. Nearby units on a single campus can look like separate sites. The review did not measure recall across the full city. Scores order the queue and are not probabilities.
