<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Eine Woche planen</h2>
<p>
	Im <strong>Menüplan</strong> steht, was du in den nächsten Tagen essen willst. Plane so viel, wie du
	magst: Ein einzelnes Abendessen genügt.
</p>

<HelpShot
	name="meal-plan"
	alt="Der Menüplan einer Woche mit geplanten Mahlzeiten, Ausgewogenheit und Einkaufsliste"
	marks={['week', 'balance', 'fill', 'list', 'choose', 'meal']}
>
	<li><strong>Pfeile.</strong> Gehe zu einer anderen Woche.</li>
	<li>
		<strong>Ausgewogenheit.</strong> Wie die Woche zu deinen Zielen und zu den Schweizer Empfehlungen
		passt.
	</li>
	<li><strong>Lücken füllen.</strong> Schlägt Gerichte für die leeren Mahlzeiten vor.</li>
	<li><strong>Einkaufsliste.</strong> Macht aus dem Plan eine Liste.</li>
	<li>
		<strong>Wählen.</strong> Plane ein Lebensmittel, ein Rezept, Reste oder nur ein Stichwort wie «auswärts
		essen».
	</li>
	<li>
		<strong>Geplante Mahlzeit.</strong> Tippe darauf, um deine Portionen zu ändern, für wie viele Personen
		und wie viel du kochst, um zu tauschen oder um sie zu erfassen, sobald du sie gegessen hast.
	</li>
</HelpShot>

<h3>Für mehr als eine Mahlzeit kochen</h3>
<p>
	Du kochst sechs Portionen und isst zwei? Setze <strong>Gekocht</strong> auf sechs. Was übrig
	bleibt, wird dir in den nächsten drei Tagen unter <strong>Reste</strong> angeboten, und die Einkaufsliste
	rechnet die Zutaten nur einmal.
</p>

<h3>Vom Plan ins Tagebuch</h3>
<p>
	Eine geplante Mahlzeit ist nicht von selbst erfasst. Am Tag selbst steht sie auf Heute bei ihrer
	Mahlzeit bereit, und ein Tipp erfasst sie.
</p>

<h2>Ausgewogenheit</h2>
<p>
	Tippe auf <strong>Ausgewogenheit</strong>, um den Schnitt der geplanten Tage mit deinen Zielen zu
	vergleichen und zu sehen, wie oft die Woche Gemüse und Früchte, Hülsenfrüchte, Fleisch, Fisch,
	Nüsse und Süsses enthält. Massstab sind die Schweizer Ernährungsempfehlungen von 2024. Gezählt
	wird nach Labels, Namen und Zutaten. Wird ein Lebensmittel nicht erkannt, fehlt ihm vielleicht nur
	ein <a href="/help/food-database">Label</a>. Die Quelle ist unter
	<a href="/help/insights#studies">Die Studien hinter den Einblicken</a> verlinkt.
</p>

<h2>Lücken füllen</h2>
<p>
	Bissbilanz schlägt für jede leere Mahlzeit ein Gericht vor, aus dem, was du in den letzten 90
	Tagen gegessen hast, und dem, was du mit 4 oder 5 Sternen bewertet hast. Du bestimmst, für welche
	Mahlzeiten und wie oft ein Gericht vorkommen darf. Tausche einen Vorschlag, der dir nicht passt,
	oder mische alle neu. Eingeplant wird erst, wenn du annimmst.
</p>

<h2>Einkaufsliste</h2>
<p>
	Erstelle die Liste aus dem Plan, für die Tage, die du wählst. Bissbilanz zählt die Zutaten aller
	Mahlzeiten in dieser Zeit zusammen.
</p>

<HelpShot
	name="shopping-list"
	alt="Die Einkaufsliste, nach Abteilung sortiert"
	marks={['share', 'add', 'check', 'more']}
>
	<li><strong>Teilen.</strong> Schickt die Liste als Text an alle, die einkaufen gehen.</li>
	<li><strong>Etwas ergänzen.</strong> Alles, was nicht im Plan steht, etwa Backpapier.</li>
	<li>
		<strong>Eintrag.</strong> Hake ihn ab, sobald er im Korb liegt. Die Zeile darunter sagt, für welche
		Mahlzeit er ist.
	</li>
	<li>
		<strong>Optionen.</strong> Ändere den Eintrag, verschiebe ihn in eine andere Abteilung oder sag, dass
		du ihn noch hast. Die Abteilung und was du zu Hause hast, merkt sich Bissbilanz für die nächste Liste.
	</li>
</HelpShot>

<p>
	Du hast den Plan geändert? Erstelle die Liste nochmals. Was du selbst ergänzt oder schon abgehakt
	hast, bleibt stehen. Die Liste funktioniert auch ohne Verbindung.
</p>
