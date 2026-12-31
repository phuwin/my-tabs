# My Tab

My Tab is a chord book for one musician. It keeps your songs with the chords above the words. It also changes the key of a song.

My Tab is a web app. It has no account, no server database and no dependencies.

![The song page. The chords are above the words, and the controls are on the right.](screenshots/play.png)

## Start the app

You need Python 3 and a web browser.

1. Open a terminal in this folder.
2. Run this command:

   ```sh
   python3 -m http.server 8765 --bind 127.0.0.1
   ```

3. Open <http://localhost:8765> in the browser.

The app opens from its cache. After you change the code, load the page two times to see the new version.

## Add a song

Paste the text of a song into the app. The app reads two formats.

Chords above the words:

```text
G            D
Morning came in sideways
```

Chords in brackets:

```text
[G]Morning came in [D]sideways
```

An empty line starts a new paragraph. A name in brackets, such as `[Chorus]`, is the name of a section.

![The song list. Each song shows its key.](screenshots/songs.png)

## Change the key

Press **−** or **+** below the key name. Each press moves the song by one semitone. The app keeps the original text, so you can always go back to the original key.

## Edit a song

Click a line on the song page. The line opens as two rows of text. The top row has the chords, and the bottom row has the words.

- To move a chord, put the caret before the chord. Press Space to move it to the right. Press Backspace to move it to the left.
- To add a chord, click above a word and type the name of the chord.
- To delete a chord, put the caret after the chord and press Backspace.
- To save the line, press Enter in the chord row or click a different place.
- To cancel the change, press Escape.

The **Edit** button opens the title, the artist, the original key and the full text.

![A line that is open for a change. The caret is before a chord.](screenshots/edit.png)

## Print a song

Press **Print**, or press Command+P on a Mac. The app finds the largest text that puts the song on one A4 page.

You can change the key, the direction, the columns, the text size and the chord size. You can also click the page and edit it. These changes are only for the paper. They do not change the song.

![The print preview, with the print options on the right.](screenshots/print.png)

## Play a song

- **Columns** shows the full song on a wide screen, if the song is not too long.
- **Scroll** moves the page at the speed that you set.
- The moon button sets the dark mode.
- On a phone, the arrow button hides the controls.

<img src="screenshots/phone-dark.png" alt="The song page on a phone in dark mode." width="300">

## Back up your songs

The songs stay in the browser. If you delete the browser data, you delete the songs.

1. Press the down arrow button on the song list. The browser downloads a JSON file.
2. Put the file in a safe place, such as Google Drive.

To get the songs back, press the up arrow button and select the file. The backup does not include the changes that you make in the print preview.

The browser connects the songs to the web address of the app. Back up the songs before you move the app to a different address.

## Test the code

You need Node.js. Run this command:

```sh
node test.mjs
```

The command tests the chord names, the key changes, the song text and the backup.

## Files

| File | Function |
| --- | --- |
| `app.js` | Shows the pages, prints the songs and saves the data |
| `sheet.js` | Edits a line on the song page and in the print preview |
| `music.js` | Reads the chords and changes the key |
| `style.css`, `print.css` | Set the design of the screen and of the paper |
| `sw.js` | Lets the app open without a network |
| `test.mjs` | Tests `music.js` |
