import { useDispatch, useSelector } from 'react-redux';
import { Button } from 'react-bootstrap';
import { addBookmarkThunk, removeBookmarkThunk } from '../../reducers/bookmarkSlice';

export default function BookmarkButton({ threadId }) {
  const dispatch = useDispatch();
  const saved = useSelector((state) =>
    state.bookmarks.savedIds.includes(threadId)
  );

  const handleClick = () => {
    if (saved) {
      dispatch(removeBookmarkThunk(threadId));
    } else {
      dispatch(addBookmarkThunk(threadId));
    }
  };

  return (
    <Button
      variant="light"
      size="sm"
      onClick={handleClick}
      aria-pressed={saved}
      aria-label={saved ? 'Unsave thread' : 'Save thread'}
      className="bookmark-btn"
    >
      <i className={saved ? 'bi bi-bookmark-fill' : 'bi bi-bookmark'}></i>
    </Button>
  );
}
