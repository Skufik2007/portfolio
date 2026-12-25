/* The hall: tables and bookings.
   shape: "round" or "rect", x and y are the centre on the plan (1000 x 620), turn is in degrees.
   zone: window, fire, quiet, bar. */
window.HALL = {
  stay: 4, // a visit takes 2 hours = 4 half-hour steps
  tables: [
    { n: 1, x: 118, y: 150, seats: 2, shape: 'round', zone: 'window', about: 'У окна, вид на мост' },
    { n: 2, x: 258, y: 150, seats: 2, shape: 'round', zone: 'window', about: 'У окна, закат прямо напротив' },
    { n: 3, x: 408, y: 152, seats: 4, shape: 'rect', w: 96, h: 58, zone: 'window', about: 'У окна, большой диван' },
    { n: 4, x: 570, y: 152, seats: 4, shape: 'rect', w: 96, h: 58, zone: 'window', about: 'У окна, вид на реку' },
    { n: 5, x: 712, y: 150, seats: 2, shape: 'round', zone: 'window', about: 'Угол у окна, самый уютный' },
    { n: 6, x: 372, y: 300, seats: 4, shape: 'round', r: 40, zone: 'hall', about: 'Центр зала, видно всё' },
    { n: 7, x: 522, y: 300, seats: 4, shape: 'round', r: 40, zone: 'hall', about: 'Центр зала, рядом сцена' },
    { n: 8, x: 690, y: 292, seats: 2, shape: 'round', zone: 'fire', about: 'У открытой кухни, слышно огонь' },
    { n: 9, x: 690, y: 398, seats: 2, shape: 'round', zone: 'fire', about: 'У открытой кухни, видно шефа' },
    { n: 10, x: 448, y: 436, seats: 6, shape: 'rect', w: 150, h: 62, zone: 'hall', about: 'Большой стол для компании' },
    { n: 11, x: 690, y: 512, seats: 4, shape: 'rect', w: 90, h: 58, zone: 'fire', about: 'Рядом с огнём, тепло зимой' },
    { n: 12, x: 124, y: 322, seats: 4, shape: 'rect', w: 58, h: 92, zone: 'quiet', about: 'Тихая комната, мягкий свет' },
    { n: 13, x: 132, y: 500, seats: 8, shape: 'rect', w: 70, h: 156, zone: 'quiet', about: 'Тихая комната, стол на компанию' },
    { n: 14, x: 330, y: 556, seats: 2, shape: 'round', r: 26, zone: 'bar', about: 'Высокий стол у бара' },
    { n: 15, x: 560, y: 556, seats: 2, shape: 'round', r: 26, zone: 'bar', about: 'Высокий стол у бара' },
  ],
  /* Returns bookings of one day: [{ n: table, from: step }], step 24 = 12:00, 25 = 12:30 and so on.
     Here the list is generated for the demo. In real work it is a request to the server
     or to a Google Sheet where the administrator writes the bookings. */
  bookings(date) {
    let seed = date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate();
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 5; i++) rnd();
    const weekend = [0, 5, 6].includes(date.getDay()), list = [];
    this.tables.forEach(t => {
      let step = 24 + Math.floor(rnd() * 8);
      while (step <= 44) {
        const evening = step >= 35 && step <= 42;
        if (rnd() < (evening ? weekend ? .26 : .18 : weekend ? .12 : .06)) { list.push({ n: t.n, from: step }); step += this.stay; }
        step += 1 + Math.floor(rnd() * 3);
      }
    });
    return list;
  },
};
