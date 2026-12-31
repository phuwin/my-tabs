# My Tab

My Tab is a chord book for one musician. It keeps your songs with the chords above the words. It finds songs by title, artist or lyrics, and it keeps set lists. It also changes the key of a song.

My Tab is a web app. It has no account, no server database and no dependencies.

Open the app at <https://phuwin.github.io/my-tabs/>. You can install it from the browser on a computer, a tablet or a phone. Your songs stay in your browser.

![The song page. The chords are above the words, and the controls are on the right.](screenshots/play.png)

## Start the app on your computer

You need Python 3 and a web browser.

1. Open a terminal in this folder.
2. Run this command:

   ```sh
   python3 -m http.server 8765 --bind 127.0.0.1
   ```

3. Open <http://localhost:8765> in the browser.

The app opens from its cache. After you change the code, load the page two times to see the new version.

## Add a song

Press **Add song**. The page looks like the finished song. Type the title and the artist, and then paste the text of the song below them. The app shows the text as a song immediately. To change the text, click it.

The app reads two formats.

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

If a song has no artist, the list shows the first five words of its lyrics.

![The song list. Each song shows its title and artist.](screenshots/songs.png)

## Find a song

Type in the search field above the song list. The app looks in the titles, the artists and the lyrics. It shows the songs with a matching title or artist first. If the match is in the lyrics, the app also shows that line. The app marks the matching words.

Capital letters, accents and punctuation make no difference. For example, `dont` finds "Don't".

A set list has the same search field. It shows the matching songs that you can add, and below them the matching songs in the set list. To change the order again, clear the search field.

![A search for a word in the lyrics. The app marks the word in each song that it finds.](screenshots/search.png)

## Change the key

Press **−** or **+** below the key name. Each press moves the song by one semitone. The app keeps the original text, so you can always go back to the original key.

## Edit a song

Click a line on the song page. The line opens as two rows of text. The top row has the chords, and the bottom row has the words.

- To move a chord, put the caret before the chord. Press Space to move it to the right. Press Backspace to move it to the left.
- To add a chord, click above a word and type the name of the chord.
- To delete a chord, put the caret after the chord and press Backspace.
- To save the line, press Enter in the chord row or click a different place.
- To cancel the change, press Escape.

To change the title or the artist, click it and type. Press Enter to save, or press Escape to cancel. If the song has no artist, click the title first, and then click **Artist**.

Press **Undo** to go back to the song before your last change on this page. Press **Redo** to get the change back. On a Mac, Command+Z and Command+Shift+Z do the same. On Windows, use Control+Z and Control+Y. A new change clears **Redo**. The app also clears **Undo** and **Redo** when you leave the song. On a phone, the menu shows these buttons only when you can use one of them.

The **Edit** button opens the title, the artist, the original key and the full text. On a phone, the name of this button is **Edit raw texts**.

![A line that is open for a change. The caret is before a chord.](screenshots/edit.png)

## Make a set list

A set list keeps songs in the order that you play them. You can have more than one set list, and a song can be in all of them.

1. Press **Set lists** on the song list. On a phone, this button is at the bottom.
2. Press **New set list** and type a name.
3. Open **Add songs** and press each song.
4. Drag a song to change the order. On a phone, hold the song for a moment, and then drag it. With a keyboard, select the song, hold **Alt** and press the up or down arrow key. To delete a song from the set list, press the trash can. The song stays in the app.

Each row shows the key and the start of your notes for the song. The song page shows the notes below the title. Press the notes to read or change all of them.

Open a song from the set list. The controls show the place of the song, such as **2 of 8**, between the **Previous** and **Next** buttons. On a phone, a button below the song also opens the next song.

When you change the key of a song from a set list, only that set list gets the new key. Press **Save key to song** to give the song the same key. If you do not change the key in a set list, the set list uses the key of the song.

If you delete a set list, the songs stay.

![A set list with five songs. Each song has buttons for its order.](screenshots/set-list.png)

## Print a song

Press **Print**, or press Command+P on a Mac. The app finds the largest text that puts the song on one A4 page.

You can change the key, the direction, the columns, the text size and the chord size. You can also click the page and edit it. These changes are only for the paper. They do not change the song. The preview has its own **Undo** and **Redo** buttons for the text on the page.

![The print preview, with the print options on the right.](screenshots/print.png)

## Play a song

- **Columns** shows the full song on a wide screen, if the song is not too long.
- **Scroll** moves the page at the speed that you set. The speed is a number from 1 to 20.
- On a phone, the play button starts and stops the scroll. The two speedometer buttons make it slower or faster.
- The app uses the light mode or the dark mode of your system. The moon button or the sun button changes the mode.
- On a phone or a tablet, move two fingers apart to make the text and the chords larger. Move them together to make them smaller.
- The sidebar button shows or hides the controls. Command+B on a Mac does the same. On a phone, a button with three dots opens them as a menu.
- A phone does not show **Print** or **Back**. To go back to the song list, use the back gesture of the phone.

<img src="screenshots/phone-dark.png" alt="The song page on a phone in dark mode, with the menu open." width="300">

## Share songs with a friend

1. Press **Share songs** on the song list. On a phone, press the button with three dots first.
2. Select the songs. You can use the search field to find them.
3. Press the **Share** button at the top. On a phone or a tablet, select an app, such as Google Drive. On a computer, select where to save the file.
4. Send the file to your friend.
5. Your friend opens My Tab, presses the up arrow button on the song list and selects the file. Your friend can select more than one file.

The file does not include your notes, unless you select **Include my notes**. It does not include your set lists. The songs of your friend stay. If your friend has the same song, the newest version stays.

The file is a copy. If you change a song later, send a new file.

To send songs to a person who does not use My Tab, select **Text files (.txt)**. The app makes one text file for each song. If you select more than one song, select one folder for all the files. The chords are in brackets before the words, in the key of the song:

```text
Minä [C]ja sinä
```

The up arrow button does not read text files. To add a text file to My Tab, copy its text and paste it into a new song.

![The Share page. Three songs have a check mark, and the file type is text.](screenshots/share.png)

## Back up your songs

The songs stay in the browser. If you delete the browser data, you delete the songs.

1. Press the down arrow button on the song list. On a phone, press the button with three dots, and then **Back up**. The app makes a JSON file with your songs and set lists.
2. Select where to save the file. Use a safe place, such as Google Drive. On an Android phone, the name of the file ends with `.json.txt`. My Tab can open this file too.

Chrome and Edge ask where to save a file. Safari and Firefox use the download folder from their settings. To get the question in these browsers, change the download setting of the browser.

To get the songs back, press the up arrow button and select the file. On a phone, press the button with three dots, and then **Restore or import**. You can select more than one file at the same time. The backup does not include the changes that you make in the print preview.

The browser connects the songs to the web address of the app. Back up the songs before you move the app to a different address.

## Test the code

You need Node.js. Run this command:

```sh
node test.mjs
```

The command tests the chord names, the key changes, the song text, the search, the shared files, the text files and the backup.

## Files

| File | Function |
| --- | --- |
| `app.js` | Shows the pages, prints the songs and saves the data |
| `sheet.js` | Edits a line on the song page and in the print preview |
| `music.js` | Reads the chords and changes the key |
| `style.css`, `print.css` | Set the design of the screen and of the paper |
| `fonts/` | Has the Nunito Sans font, with all the Vietnamese letters. The license is in `OFL.txt` |
| `sw.js` | Lets the app open without a network |
| `test.mjs` | Tests `music.js` |
