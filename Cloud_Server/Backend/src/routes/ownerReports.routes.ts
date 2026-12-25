import { Router } from "express";
import { requireAppAccess, requireOwner } from "../middleware/auth.middleware";
import {
  getReportMeta,
  getOrderHistoryReport,
  getOrderPaymentsReport,
  getBestSellersReport,
  getItemVelocityReport,
  getSalesExpensesReport,
  getTaxReport,
  getPnlReport,
} from "../controllers/ownerReports.controller";

const router = Router();

router.use(requireAppAccess, requireOwner);

router.get("/meta", getReportMeta);
router.get("/order-history", getOrderHistoryReport);
router.get("/payments", getOrderPaymentsReport);
router.get("/best-sellers", getBestSellersReport);
router.get("/item-velocity", getItemVelocityReport);
router.get("/sales-expenses", getSalesExpensesReport);
router.get("/tax", getTaxReport);
router.get("/pnl", getPnlReport);

export default router;