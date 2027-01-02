<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Barcode scannen</h2>
<p>
	Die Schaltfläche zum Scannen steht bei <strong>Essen erfassen</strong> neben der Suche. Richte die Kamera
	auf den Barcode eines verpackten Produkts. Ist es schon in deiner Lebensmitteldatenbank, kannst du es
	direkt erfassen. Sonst sucht Bissbilanz es bei Open Food Facts und füllt ein neues Lebensmittel aus,
	das du prüfst und speicherst.
</p>

<h2>Nährwerttabelle scannen</h2>
<p>
	Das Produkt ist nicht bei Open Food Facts? Erstelle das Lebensmittel selbst und lass die Kamera
	die Nährwerttabelle lesen.
</p>

<HelpShot
	name="new-food"
	alt="Das Formular für ein neues Lebensmittel mit der Schaltfläche zum Scannen des Etiketts"
	marks={['label', 'barcode', 'per', 'save']}
>
	<li>
		<strong>Etikett scannen.</strong> Fotografiere die Nährwerttabelle auf der Verpackung. Das Foto wird
		auf deinem Gerät gelesen und nie hochgeladen. Kalorien, Makros und die erkannten Nährstoffe kommen
		ins Formular.
	</li>
	<li>
		<strong>Barcode.</strong> Scanne ihn auch gleich, dann genügt er beim nächsten Mal.
	</li>
	<li>
		<strong>Werte pro.</strong> Wähle, ob die Zahlen auf der Packung für eine Portion oder für 100 g gelten.
	</li>
	<li>
		<strong>Speichern.</strong> Prüfe die Zahlen zuerst, beim Scannen kann eine falsch gelesen werden.
	</li>
</HelpShot>

<h2>Lebensmittel ohne Barcode</h2>
<p>
	Reis, Äpfel oder Brot haben keinen Barcode. Suche sie bei Essen erfassen: Zuerst kommen deine
	eigenen Lebensmittel, dann die Schweizer Nährwertdatenbank, danach Produkte, die andere
	gespeichert haben, und Open Food Facts.
</p>

<HelpShot
	name="swiss-foods"
	alt="Eine Suche nach Reis mit eigenen Lebensmitteln und Treffern der Schweizer Nährwertdatenbank"
	marks={['own', 'source', 'add']}
>
	<li><strong>Deine eigenen Lebensmittel</strong> stehen zuoberst.</li>
	<li>
		<strong>Schweizer Nährwertdatenbank.</strong> Werte für Grundnahrungsmittel, wie sie in der
		Schweiz gegessen werden, vom Bundesamt für Lebensmittelsicherheit und Veterinärwesen (<a
			href="https://naehrwertdaten.ch/de/"
			target="_blank"
			rel="noopener noreferrer">naehrwertdaten.ch</a
		>). Sie gelten pro 100 g und enthalten auch Vitamine und Mineralstoffe.
	</li>
	<li>
		<strong>Plus.</strong> Speichert das Lebensmittel in deiner Liste und erfasst es.
	</li>
</HelpShot>

<p>
	Woher die Werte auch kommen, sie werden in <em>deine</em> Lebensmitteldatenbank kopiert. Warum das
	so ist und wie du einen falschen Wert korrigierst, steht unter
	<a href="/help/food-database">Deine Lebensmitteldatenbank</a>.
</p>
