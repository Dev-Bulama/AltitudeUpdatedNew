// DEMO DATA. Article bodies, keyed by journal entry id. Sanitised rich text.
const p = (...xs) => xs.map((x) => `<p>${x}</p>`).join('');
const q = (x) => `<blockquote><p>${x}</p></blockquote>`;
const h = (x) => `<h2>${x}</h2>`;

export const journalBodies = {
  1: p(
    'The hill behind the clinic does not have a name. On the survey map it is a number, 412, printed so small that I had it wrong for a year. I thought it was 442. I had been telling people I climbed something thirty metres taller than I did.',
    'I started because of the bus. The early one was too early and the late one was too late, so I had forty minutes each morning with nothing to do but sit in the records office and be found. If you work in a clinic, you know what being found means. So I went out of the back door and up.',
  ) + h('The second bend') + p(
    'For the first month I never got past the second bend. There is a flat stone there, and from it you can see the clinic roof, the road and the water tank with the football stuck behind it. I would sit on the stone, feel that I had failed to reach the top, and go down again.',
    'It took me an embarrassingly long time to notice that I felt better on the days I went to the second bend than on the days I did not. The top had nothing to do with it. That became the first practice in the book: choose the second bend, and stop there on purpose.',
  ) + q('The top had nothing to do with it.') + h('The page that nearly got cut') + p(
    'My editor wanted to lose the page about the football. It does not teach anything, she said, and she was right. But every reader who has written to me has mentioned that football. I think it is because it was simply there every morning, not improving, not getting any closer, and I was fond of it.',
    'It is still there. I looked last week. Someone has planted cassava along the lower path, so you have to go round now, which adds four minutes. I have decided that this is also part of the walk.',
  ),
  2: p(
    'Most ledgers lie, but they lie politely. A missing camel is rarely missing. It has usually been eaten, given away at a wedding, or written down as something else. These six questions are for groups reading Salt Roads North. They avoid the last thirty pages.',
  ) + `<ol><li><strong>Who is the ledger for?</strong> The uncle says it is for the family. Find a page where that cannot be true.</li><li><strong>What does Zainab know on page one</strong> that the adults need two hundred pages to say aloud?</li><li><strong>Rekiya lies nine times</strong> before the well. Which lie would you have told?</li><li><strong>Is Sadiya’s memory a gift or a job?</strong> Notice who asks her to remember things, and when.</li><li><strong>What is interest?</strong> The word changes meaning in chapter five. Your group will disagree about when.</li><li><strong>Would you have gone north?</strong> Answer before you discuss it, on paper, and swap.</li></ol>`
  + h('A practical note') + p(
    'The book divides well into three evenings: up to the well, up to the end of “Interest”, and the rest. If you only have one evening, read the first chapter aloud and argue about the uncle. Groups have told me this takes about two hours and most of a pot of tea.',
  ),
  3: p(
    'I drew the house before I wrote a sentence. Nine rooms, nine lamps, one staircase, on the back of an electricity bill. I knew where everyone slept and which floorboard complained. Then I moved flat, and the bill went with the recycling.',
    'My first thought was to draw it again. I got as far as the kitchen and realised that I had moved the window. I could not remember whether it faced the yard or the road, and I noticed that I did not want to know.',
  ) + h('What the house did next') + p(
    'After that I stopped checking. If a character needed a door, there was a door. A careful reader will find that the long hall gets longer between chapters three and six. For a while I thought I would fix it. Then a friend read the draft and said the hall frightened her, and she could not say why.',
  ) + q('I had moved the window, and I noticed that I did not want to know.') + p(
    'Children do not have floor plans. They have the way to the kitchen and the way past the room nobody uses. Losing the drawing gave me Hadiza’s house in place of mine.',
    'The bill was for eleven thousand naira, by the way. I had paid it. I still have the receipt.',
  ),
  4: p(
    'Dust has a direction. Before you know this, harmattan is only a colour, a pale lid put over everything from December. Once you know it, the morning reads like a page.',
    'Start with your washing line. Dust settles on the side of a thing that faces away from the wind, where the air slows down and lets go of what it is carrying. Run a finger along the line. The clean side points to where the wind has come from.',
  ) + h('Three things to look for') + `<ul><li><strong>The sun at nine.</strong> If you can look straight at it, the dust is high and will stay. If it hurts, the haze is shallow and may lift by noon.</li><li><strong>The far tree.</strong> Choose one, about a kilometre off. On a day when you lose it, close the windows on the north-east side first.</li><li><strong>Your lips.</strong> They know before the barometer does.</li></ul>`
  + p('My grandmother’s rule was simpler. If the goats were facing the wall, she said, so should you be. I have checked this against a weather station for one season. The goats were right eleven days out of fourteen.'),
  5: p(
    'The guillotine broke on a Monday. In a printing firm that is not an inconvenience. It is the whole building holding its breath. We had forty thousand programmes to trim, a customer who rang on the hour, and by ten o’clock seven people had asked me to call a meeting.',
    'I went and bought rice instead. When I came back I put it on the packing table, waited until everybody had a plate, and asked one question: what would you do if I were not here?',
  ) + p(
    'There was a silence. Then Ibinabo, who had been with us five weeks, said that her cousin had a guillotine in Aba, and that a van leaves at two.',
    'Nobody had decided anything. There were no minutes. But at ten past two there was a van, and on Friday there were programmes. I have thought about that lunch for fifteen years.',
  ) + q('What would you do if I were not here?') + p('I am not against meetings. I am against meetings that are called because somebody is frightened. Ours would have lasted two hours, and at the end of it I would have been the only person in the room allowed to have an idea.'),
  6: p('This entry includes a deleted chapter and is available to readers who own the book.'),
};
export const journalTags = { 1: ['walking', 'first drafts'], 2: ['book clubs', 'family'], 3: ['first drafts', 'houses'], 4: ['weather', 'out of doors'], 5: ['work', 'food'], 6: ['rivers', 'first drafts'] };
