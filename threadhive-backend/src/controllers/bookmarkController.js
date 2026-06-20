import {
  createBookmark,
  removeBookmark,
  fetchUserBookmarks,
} from "../services/bookmarkService.js";
import { createAppError } from "../utils/createAppError.js";

export const getBookmarks = async (req, res) => {
  const bookmarks = await fetchUserBookmarks(req.user.userId);
  res.status(200).json({
    success: true,
    message: "Bookmarks fetched successfully",
    data: bookmarks,
  });
};

export const addBookmark = async (req, res) => {
  const { threadId } = req.body;
  if (!threadId) {
    throw createAppError("threadId is required", 400);
  }

  const { bookmark, created } = await createBookmark(
    req.user.userId,
    threadId,
  );
  res.status(created ? 201 : 200).json({
    success: true,
    message: created
      ? "Thread bookmarked successfully"
      : "Thread already bookmarked",
    data: bookmark,
  });
};

export const deleteBookmark = async (req, res) => {
  const bookmark = await removeBookmark(req.user.userId, req.params.threadId);
  res.status(200).json({
    success: true,
    message: "Bookmark removed successfully",
    data: bookmark,
  });
};
