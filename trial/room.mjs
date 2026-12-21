export const question = "Pick a room for the listening session.";
export const seats = `$seats = 12
Card("Seats", [
 Slider($seats, 1, 50, label: "Listeners"),
 Metric("Monthly", "$" + fmt($seats * 29)),
 Button("choose room", Send($seats + " listeners"), variant:"primary")
])`;
