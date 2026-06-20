import express from "express";
import authHandler from "../middleware/authHandler.js";
import {
  getBookmarks,
  addBookmark,
  deleteBookmark,
} from "../controllers/bookmarkController.js";

const router = express.Router();

router.get("/", authHandler, getBookmarks);
router.post("/", authHandler, addBookmark);
router.delete("/:threadId", authHandler, deleteBookmark);

export default router;
