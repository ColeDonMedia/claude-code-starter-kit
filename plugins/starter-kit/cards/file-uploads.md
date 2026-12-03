# Card: file uploads

**When:** people upload files: documents, attachments, photos, avatars, video, or a spreadsheet to import.

## Rules
1. **The server checks every file,** whatever the browser checked: a size limit, and the type read from the file's first bytes,
   never from its name or the type the browser claims. Everything else is refused before it is stored.
2. **Files are stored under generated names,** outside the app's code and public folder; the original name is kept only as
   data and shown as text.
3. **Files are served so they cannot run as pages:** your own `Content-Type`, `X-Content-Type-Options: nosniff`, and
   `Content-Disposition: attachment` for anything but the image types you allow. SVG and HTML are never shown inline on the app's address.
4. **Every download checks access:** a file belongs to an account; links to private files are signed and expire.
5. **Big files resume:** above about 20 MB, or for phones on weak networks, use Uppy in the browser with the tus protocol (`@uppy/tus` to
   `@tus/server` or `tusd`), or `@uppy/aws-s3` multipart straight to the storage service. Small files can be a plain form post.
6. **Photos lose their hidden data:** images are re-encoded, location data (EXIF) removed, and size capped.
7. **Limits per account:** how many files and how much space, plus a rate limit on uploads.
8. **Slow work runs in a background job:** thumbnails, imports, virus scans. The screen shows progress and failure.
9. **Nothing is left behind:** deleting a record deletes its files, and unfinished uploads are cleaned up on a schedule.

## Prove it with tests
- A file one byte over the limit is refused with a clear message, and nothing is stored.
- A file named `.png` that is really HTML is refused.
- A file named `../../x` or `<b>hi</b>.pdf` is stored under a generated name and its name shown as plain text.
- Another account cannot download the file by its link or id (404).
- An uploaded SVG or HTML file downloads instead of opening as a page on the app's address.
- A photo's location data is gone after upload.
- If the plan has large files: an upload stopped halfway finishes from where it stopped.

## Common mistakes
Trusting the file name or the browser's type; keeping uploads in a public folder under the user's file name; showing uploaded
HTML or SVG on the app's own address (it runs as the app); no size limit until the disk fills; files left behind after a delete;
resizing images inside the request.
