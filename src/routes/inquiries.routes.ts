import { Router } from "express";
import {
  bulkDeleteInquiries,
  bulkUpdateInquiries,
  createInquiry,
  deleteInquiry,
  getInquiriesStats,
  getInquiry,
  getPaginatedInquiries,
  updateInquiry,
} from "../controllers/inquiries.controller";
import { requireRoles } from "../middlewares/requireAdmin";

const router = Router();

router.post("/", createInquiry);

router.get(
  "/",
  requireRoles(["ADMIN", "EDITOR", "VIEWER"]),
  getPaginatedInquiries,
);

router.get(
  "/stats",
  requireRoles(["ADMIN", "EDITOR", "VIEWER"]),
  getInquiriesStats,
);

// Bulk actions
router.put("/bulk", requireRoles(["ADMIN", "EDITOR"]), bulkUpdateInquiries);

router.delete("/bulk", requireRoles(["ADMIN"]), bulkDeleteInquiries);

// Individual inquiry actions
router.get("/:id", requireRoles(["ADMIN", "EDITOR", "VIEWER"]), getInquiry);

router.put("/:id", requireRoles(["ADMIN", "EDITOR"]), updateInquiry);

router.delete("/:id", requireRoles(["ADMIN"]), deleteInquiry);

export default router;
