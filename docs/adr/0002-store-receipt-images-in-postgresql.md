# 2. Store receipt images in PostgreSQL

Date: 2026-12-06

## Status

Accepted

## Context

Shipments can carry receipt images as supporting evidence. A shipment without its receipt, or a receipt without its shipment, is a weaker record. CSK has no managed private object store yet. Development may happen on Vercel, where Vercel Blob is the obvious, convenient option.

Receipt photos are expected to be few, since each one belongs to a shipment.

## Decision

- Store receipt images in a separate attachment table in Klokkylen's PostgreSQL database, not in a separate object store.
- Serve them only through an admin-authorized endpoint.
- When an image is replaced, record who replaced it and when, and delete the superseded image from live storage.
- Vercel Blob may be used only in a preview experiment with sample data. Any testing with real receipt uploads uses the PostgreSQL storage path.

## Consequences

- One backup and restore process covers shipments and their receipts together. Before production, a restore must be shown to recover both.
- There are no extra credentials, buckets, or bucket permissions to manage, and no risk of a public image URL leaking.
- The database grows with receipt images. That's expected to be acceptable at Klok's volume. Keep images in their own table so queries on shipments don't load image bytes.
- If CSK later offers a managed private object store, revisit this decision. Moving images would mean migrating the attachment table, not changing the shipment model.
