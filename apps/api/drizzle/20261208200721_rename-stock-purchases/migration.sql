ALTER TABLE "klokkylen"."shipment_audit" RENAME TO "stock_purchase_audit";--> statement-breakpoint
ALTER TABLE "klokkylen"."shipment_lines" RENAME TO "stock_purchase_lines";--> statement-breakpoint
ALTER TABLE "klokkylen"."shipments" RENAME TO "stock_purchases";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" RENAME COLUMN "shipment_id" TO "stock_purchase_id";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" RENAME COLUMN "shipment_line_id" TO "stock_purchase_line_id";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_audit" RENAME COLUMN "shipment_id" TO "stock_purchase_id";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_lines" RENAME COLUMN "shipment_id" TO "stock_purchase_id";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_lines" RENAME CONSTRAINT "shipment_lines_positive_quantity" TO "stock_purchase_lines_positive_quantity";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_lines" RENAME CONSTRAINT "shipment_lines_nonnegative_amounts" TO "stock_purchase_lines_nonnegative_amounts";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchases" RENAME CONSTRAINT "shipments_pant_nonnegative" TO "stock_purchases_pant_nonnegative";--> statement-breakpoint
ALTER INDEX "klokkylen"."liquor_bottles_shipment_line_idx" RENAME TO "liquor_bottles_stock_purchase_line_idx";--> statement-breakpoint
ALTER INDEX "klokkylen"."shipment_lines_product_idx" RENAME TO "stock_purchase_lines_product_idx";--> statement-breakpoint
ALTER INDEX "klokkylen"."shipments_arrived_idx" RENAME TO "stock_purchases_arrived_idx";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_lines" RENAME CONSTRAINT "shipment_lines_position" TO "stock_purchase_lines_position";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" RENAME CONSTRAINT "liquor_bottles_shipment_id_shipments_id_fkey" TO "liquor_bottles_stock_purchase_id_stock_purchases_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" RENAME CONSTRAINT "liquor_bottles_shipment_line_id_shipment_lines_id_fkey" TO "liquor_bottles_stock_purchase_line_id_stock_purchase_lines_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_audit" RENAME CONSTRAINT "shipment_audit_account_id_accounts_id_fkey" TO "stock_purchase_audit_account_id_accounts_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_audit" RENAME CONSTRAINT "shipment_audit_pkey" TO "stock_purchase_audit_pkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_audit" RENAME CONSTRAINT "shipment_audit_shipment_id_shipments_id_fkey" TO "stock_purchase_audit_stock_purchase_id_stock_purchases_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_lines" RENAME CONSTRAINT "shipment_lines_pkey" TO "stock_purchase_lines_pkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_lines" RENAME CONSTRAINT "shipment_lines_product_id_products_id_fkey" TO "stock_purchase_lines_product_id_products_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_lines" RENAME CONSTRAINT "shipment_lines_shipment_id_shipments_id_fkey" TO "stock_purchase_lines_stock_purchase_id_stock_purchases_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchases" RENAME CONSTRAINT "shipments_account_id_accounts_id_fkey" TO "stock_purchases_account_id_accounts_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchases" RENAME CONSTRAINT "shipments_pkey" TO "stock_purchases_pkey";
