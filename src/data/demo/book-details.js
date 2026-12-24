// DEMO DATA. Long-form fields of `books`, keyed by book id. All invented.
// description is sanitised rich text, as the admin editor will store it.
const p = (...xs) => xs.map((x) => `<p>${x}</p>`).join('');

export const series = [
  { id: 1, slug: 'the-lamplit-novels', name: 'The Lamplit Novels' },
  { id: 2, slug: 'climbing-quietly', name: 'Climbing Quietly' },
];

export const bookDetails = {
  1: {
    series_id: 2, series_position: 1, related: [13, 10, 6], tags: ['steady', 'hopeful'],
    description: p(
      'In the worst year of her family’s life, a clinic administrator starts climbing the hill behind her workplace each morning. She is not fit, she is not trying to be, and she does not reach the top until page 190.',
      'What she brings down instead is a set of twelve practices, each small enough to do on a day when nothing else gets done. Leave one light off. Write the list, then halve it. Walk to the second bend and stop there on purpose.',
    ) + '<h3>How to use it</h3>' + p('Read it straight through in an afternoon, or take one practice a week for a season. Every chapter ends with a single page to write on, and permission to leave it blank.'),
    toc: ['Base camp', 'The first bend', 'Carrying less', 'Weather you did not order', 'Company on the path', 'The false summit', 'Coming down well'],
    who_for: ['You are coming out of a hard year and are tired of being told to bounce back.', 'You want practices that take ten minutes, not a new personality.', 'You like your advice with a story attached.'],
  },
  2: {
    related: [7, 3], tags: ['adventure', 'absorbing'],
    description: p(
      'When their uncle dies, three sisters inherit a house in the north, forty camels and a ledger with forty-one names in it. Every name has been paid, except one.',
      'Zainab can count. Rekiya can lie. Sadiya, the youngest, can remember everything anyone has ever said to her. Together they follow the ledger up the old salt road, one debt at a time, toward a creditor who has been waiting for sixty years.',
      'Salt Roads North is a long, warm, argumentative novel about what families owe each other and who gets to write it down.',
    ),
    toc: ['The ledger', 'Forty camels', 'What Rekiya said', 'The well at Tazawa', 'Interest', 'The forty-first name'],
    who_for: ['You want a big family story to live in for a fortnight.', 'You enjoy sisters who talk over one another.', 'Your book club likes something to argue about.'],
  },
  3: {
    series_id: 1, series_position: 1, related: [12, 7], tags: ['mysterious', 'quiet'],
    description: p(
      'Every evening for as long as anyone remembers, Grandmother has lit nine lamps. On an ordinary Tuesday she lights eight, and asks who wants yam.',
      'Nobody mentions it. Nobody mentions it on Wednesday either. It falls to eleven-year-old Hadiza to ask what the ninth lamp was for, and to open the door of the room it used to stand in.',
      'A family mystery in nine parts, each darker than the last by exactly one lamp.',
    ),
    toc: ['Stairs', 'Kitchen', 'The long hall', 'Father’s desk', 'The well', 'The room we did not use', 'Matches', 'Yam', 'The window'],
    who_for: ['You like a mystery where the clues are domestic.', 'You read with the lights low.', 'You have ever wondered what your grandparents were not telling you.'],
  },
  4: {
    related: [9], tags: ['curious', 'calm'],
    description: p(
      'Obiora Nwakandu could name eleven kinds of rain in his mother’s language and could not explain a single one. So he spent a year outdoors with a notebook, a cheap barometer and a great many questions for fishermen.',
      'The result is a month-by-month guide to the sky over West Africa for people who have never looked at a weather map. You will learn to smell a squall line, read harmattan dust and know when to bring the washing in.',
    ),
    toc: ['January: dust', 'March: the first false rain', 'May: squall lines', 'July: the long wet', 'August: the break', 'November: clear'],
    who_for: ['You talk about the weather and would like to be right.', 'You garden, fish, farm or hang out laundry.', 'You want to teach a child to look up.'],
  },
  5: {
    related: [13, 11, 8], tags: ['practical', 'brisk'],
    description: p(
      'The printing firm was three weeks behind, the guillotine was broken and everybody wanted a meeting. Tamuno Ekwerigha cancelled it, bought lunch, and asked one question. They shipped on Friday.',
      'This is a short, unfussy book about running a team at a walking pace: when to decide, when to wait, and how to ask a question that does not already contain your answer.',
    ) + '<h3>Inside</h3><ul><li>A one-page test for whether a meeting should exist</li><li>Nine questions that get honest replies</li><li>What to say when someone senior is in a hurry</li></ul>',
    toc: ['The meeting we did not have', 'Slow is not late', 'Nine questions', 'Lunch as infrastructure', 'Saying no upstairs', 'The Friday test'],
    who_for: ['You manage people and miss doing the work.', 'Your calendar has a calendar.', 'You have two hours, not two weeks.'],
  },
  6: {
    series_id: 2, series_position: 2, related: [1, 10], tags: ['calm', 'short'], language: 'English and Yoruba',
    description: p(
      'One page for each week of the year, meant for the ten minutes between the last job and sleep. Some are prayers, some are recipes, and one is a set of instructions for sitting on a step.',
      'Each reading appears in English with a Yoruba version facing it, so it can be read aloud in the language the house is quietest in.',
    ),
    toc: ['Kindling', 'Weeks 1 to 13', 'Weeks 14 to 26', 'Weeks 27 to 39', 'Weeks 40 to 52', 'Ash'],
    who_for: ['You want to end the day with something other than a screen.', 'You read aloud, to children or to yourself.', 'You need a gift that is not too much.'],
  },
  7: {
    related: [3, 2], tags: ['absorbing', 'quiet'],
    description: p(
      'Thirty years after the dam, the driest season on record brings a village back up out of the water. First the church, then the school wall, then the street where Ebiere’s father grew up and will not discuss.',
      'The families come back too, with folding chairs and photographs, to walk about in their own past for a few weeks before the rains. Not everyone who arrives was invited. Not everything the river kept is a memory.',
    ),
    toc: ['Low water', 'The west window', 'Folding chairs', 'Inventory', 'The last house', 'First rain'],
    who_for: ['You love a novel with a strong sense of place.', 'Your family has a house you can no longer visit.', 'You do not mind crying on public transport.'],
  },
  8: {
    related: [13, 5], tags: ['thoughtful', 'short'],
    description: p(
      'For one year an accountant kept two sets of books. One was for the tax office. The other recorded everything else: phone calls returned, evenings wasted, a mango given by a stranger, eleven arguments and what each one cost.',
      'Then she tried to balance it. The workings are all here, including the errors.',
    ),
    toc: ['Opening balance', 'Income, various', 'Losses carried forward', 'Depreciation', 'Goodwill', 'Closing the year'],
    who_for: ['You find spreadsheets oddly comforting.', 'You suspect you are richer than you feel, or poorer.', 'You keep a diary, or keep meaning to.'],
  },
  9: {
    related: [4, 2], tags: ['adventure', 'thoughtful'],
    description: p(
      'After his mother’s funeral, Obiora Nwakandu found a biscuit tin of road maps, each folded wrongly and in the same way, so that one square was always on top. Nine maps, nine squares. He had never heard of any of the places.',
      'He went to all of them. This is what was there.',
    ),
    toc: ['The biscuit tin', 'Square one', 'The ferry that had stopped', 'A town with two names', 'Square nine'],
    who_for: ['You still keep a paper map in the car.', 'You are curious about who your parents were before you.', 'You like travel writing with very little airport in it.'],
  },
  10: {
    series_id: 2, series_position: 3, related: [13, 1, 6], tags: ['hopeful', 'practical'],
    description: p(
      'A bus driver who retrained as a baker. A headteacher who learned to swim at sixty-one. A man who apologised to his brother after twenty years, badly, and then did it again better.',
      'Ireoluwa Fashgrey spent two years with people who began again, and asked what they did on the second day. Not the brave first morning, which makes a good story, but the Tuesday after it.',
    ),
    toc: ['The second day', 'Borrowed tools', 'Being bad at things', 'Money, honestly', 'The people who do not clap', 'Last Thursday'],
    who_for: ['You are starting over, by choice or otherwise.', 'You have the first day planned and nothing after it.', 'You would rather hear from bakers than from billionaires.'],
  },
  11: {
    related: [5], tags: ['practical', 'warm'],
    description: p(
      'Every room Tamuno Ekwerigha has ever run well had about twelve chairs in it. A canteen, a print floor, a school board: the good weeks came when the group was small, the kettle was on and whoever was in charge did the washing up.',
      'A brief, funny case for keeping things the size of a table.',
    ),
    toc: ['The kettle', 'Why twelve', 'Who washes up', 'The thirteenth chair', 'Leaving the room'],
    who_for: ['You run a committee, a kitchen or a congregation.', 'You suspect the reorganisation will not help.', 'You read in lunch breaks.'],
  },
  12: {
    series_id: 1, series_position: 2, related: [3], tags: ['mysterious', 'brisk'],
    description: p(
      'The night train leaves with eleven passengers. The conductor, a careful man, has clipped twelve tickets. He counts the carriage again. Then the lights go out for four minutes, and when they come back there are twelve.',
      'Nobody admits to having just arrived. The next station is Zungeru, at dawn, and the doors do not open until then.',
    ),
    toc: ['Departure', 'Twelve tickets', 'Four minutes', 'The dining car', 'Minna, not stopping', 'Dawn'],
    who_for: ['You want one sitting, one carriage and one very good question.', 'You like a mystery that plays fair.', 'You have a journey coming up.'],
  },
};

// Physical details used by book_formats rows.
export const physicalSpecs = { 1: [420, '14 x 21 cm'], 2: [610, '15 x 23 cm'], 3: [540, '15 x 23 cm'], 4: [310, '13 x 20 cm'], 5: [260, '13 x 20 cm'], 6: [190, '11 x 18 cm'], 7: [580, '15 x 23 cm'], 8: [280, '13 x 20 cm'], 9: [350, '13 x 20 cm'], 10: [300, '13 x 20 cm'], 11: [240, '13 x 20 cm'], 12: [400, '13 x 20 cm'] };
