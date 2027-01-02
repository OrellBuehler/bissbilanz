<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Warum du deine eigene Datenbank aufbaust</h2>
<p>
	Bissbilanz setzt dich nicht vor einen Katalog mit Millionen halbrichtiger Einträge. Du baust dir
	deine eigene Liste auf. Jedes Lebensmittel, das du einmal hinzufügst, gehört dir, mit deiner
	Portionsgrösse und den Werten von der Packung, die du wirklich gekauft hast, und ist danach nur
	einen Tipp entfernt. Das Scannen und die Lebensmitteldatenbanken füllen den ersten Eintrag für
	dich aus. Nach ein paar Wochen ist das meiste, was du isst, in deiner Liste.
</p>
<p>
	Am schnellsten geht es mit einem <a href="/help/ai-assistant">KI-Assistenten</a>: Beschreibe, was
	du gegessen hast, und er legt die Lebensmittel und Rezepte an und erfasst die Einträge für dich.
</p>

<HelpShot
	name="foods"
	alt="Die Seite Lebensmittel mit Suche, Tabs und der Liste"
	marks={['duplicates', 'menu', 'create', 'search', 'tabs', 'log']}
>
	<li>
		<strong>Doppelte Lebensmittel.</strong> Zeigt Lebensmittel, die nach demselben Produkt aussehen. Im
		Web steht es im Menü daneben.
	</li>
	<li>
		<strong>Menü.</strong> Wähle mehrere Lebensmittel auf einmal aus, teile Lebensmittel als Paket
		mit jemandem oder importiere eines. Im Web importierst du hier auch
		<a href="/help/import-export">Lebensmittel aus einer CSV-Datei</a>.
	</li>
	<li><strong>Plus.</strong> Erstellt ein Lebensmittel oder ein Rezept.</li>
	<li><strong>Suche.</strong> Nach Name, Marke oder Label.</li>
	<li>
		<strong>Tabs.</strong> Alle Lebensmittel, zuletzt erfasste, deine Favoriten und was du bewertet hast.
	</li>
	<li><strong>Plus in einer Zeile.</strong> Erfasst das Lebensmittel sofort.</li>
</HelpShot>

<h2>Die Seite eines Lebensmittels</h2>
<p>Tippe auf ein Lebensmittel, um alles darüber zu sehen.</p>

<HelpShot
	name="food"
	alt="Die Seite eines Lebensmittels mit Kalorien, Makros, Bewertung und Nährstoffen"
	marks={['favorite', 'edit', 'rating', 'log']}
>
	<li><strong>Herz.</strong> Macht es zum Favoriten.</li>
	<li>
		<strong>Bearbeiten.</strong> Name, Marke, Portionsgrösse, Nährwerte, Barcode, Labels und Foto.
	</li>
	<li><strong>Bewertung.</strong> Ein bis fünf Sterne und eine Notiz.</li>
	<li><strong>Erfassen.</strong> Wähle die Menge und füge es der Mahlzeit hinzu.</li>
</HelpShot>

<p>
	Ein Wert sieht nach dem Scannen falsch aus? Bearbeite das Lebensmittel und korrigiere ihn. Das
	ändert nur deine Kopie, und die Tage, an denen du es schon erfasst hast, sind gleich mit
	korrigiert. Hat ein Produkt eine neue Rezeptur und die alten Werte stimmten, erstelle besser ein
	neues Lebensmittel.
</p>

<h2>Duplikate und Zusammenführen</h2>
<p>
	Dasselbe Lebensmittel steht zweimal in deiner Liste? Bissbilanz weist auf der Seite Lebensmittel
	auf mögliche Duplikate hin. Wähle, welches bleibt, und alle Einträge, Rezepte und Favoriten des
	anderen ziehen um, bevor es entfernt wird. Um zwei Lebensmittel zusammenzuführen, die nicht
	erkannt wurden, öffne eines davon und wähle im Menü <strong>Zusammenführen mit…</strong>.
</p>

<h2>Labels</h2>
<p>
	Labels sind kurze englische Wörter dafür, was ein Lebensmittel ist, zum Beispiel <em>banana</em>,
	<em>bread</em> oder <em>bottle</em>, auch wenn sein Name deutsch ist. Sie machen die Suche
	schlauer: «bread» findet das «Vollkornbrot», sobald es dieses Label hat. Und sie sagen dem
	<a href="/help/meal-plan">Menüplan</a>, was als Gemüse, Hülsenfrüchte oder Fleisch zählt. Ein
	Barcode-Scan füllt sie aus der Kategorie des Produkts aus, und du kannst sie beim Bearbeiten des
	Lebensmittels ändern.
</p>
<p class="flex items-center gap-2 text-sm text-muted-foreground">
	<Badge variant="outline">iPhone</Badge>
	<span>
		Visual Intelligence kann ausserdem abgleichen, was die Kamera sieht, mit einem Lebensmittel mit
		Label in deiner Datenbank, siehe
		<a href="/help/mobile-extras">iPhone- &amp; Android-Extras</a>.
	</span>
</p>

<h2>Fotos</h2>
<p>
	Füge beim Bearbeiten ein Foto hinzu. Es erscheint überall neben dem Lebensmittel, und du findest
	das richtige schneller, als wenn du Namen liest.
</p>
