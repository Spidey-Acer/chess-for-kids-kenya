# Chess for Kids Kenya

A free chess trainer for children in Kenya, in English and Kiswahili. It has eight lessons, 36 one-move puzzles, and games against the computer. It is one small page: it works offline, needs no account, shows no ads and collects nothing.

**Play:** <https://www.peterkibet.co.ke/chess/>

**One file to keep or share:** [chess-for-kids-kenya.html](docs/chess-for-kids-kenya.html). Download it and open it in a browser. It is smaller than most photos, so it can go to a parent or a class by WhatsApp, Bluetooth or memory card.

## At home or at school

- On a phone, tap a piece and then its square, or drag it there.
- On a computer, use the mouse, or Tab to the board, the arrow keys and Enter.
- On a projector, let the children take turns choosing the move. **Hint** shows one.
- After the first visit the web page also opens without internet.
- Solved tasks and the language are kept on that device only. **Clear progress** removes them.

## Change it

You need Node 22 and, for the browser tests, Microsoft Edge.

```
npm install
npm run check
npm run build
npm test
```

`npm run build` writes the finished page to `docs/`. Commit that folder with your change. All of `docs/` together is a complete website for any static host.

To add a lesson task, put its starting position (FEN), goal and full answers into `src/positions.ts`, and its cue and hint in both languages into `src/strings.ts`. The tests refuse a task that cannot be solved, and a puzzle with more than one answer. `npm run puzzles` makes the 36 puzzles again from a fixed seed.

Corrections to the Kiswahili are very welcome.

## Where it comes from

This project began in 2025 as a desktop program that analysed finished games with Stockfish and a language model. That version is still in the history, up to commit `802fd06`.

The code is under the MIT licence. The rules of chess come from [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause), the pieces are by Cburnett (BSD), and the letters are Andika by SIL International (SIL Open Font License 1.1). The page carries all these notices. See [third-party notices](THIRD_PARTY_NOTICES.txt) and [Andika's licence](assets/OFL.txt).
