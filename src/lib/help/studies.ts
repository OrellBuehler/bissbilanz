type Study = { title: string; source: string; url: string };

const pubmed = (id: number) => `https://pubmed.ncbi.nlm.nih.gov/${id}/`;

/** What the insights rely on, as the help center cites it. Titles stay in the language of the paper. */
export const studies = {
	'energy-intake': {
		title: 'Estimating changes in free-living energy intake and its confidence interval',
		source: 'Hall and Chow, American Journal of Clinical Nutrition, 2011',
		url: pubmed(21562087)
	},
	'energy-per-kg': {
		title: 'What is the required energy deficit per unit weight loss?',
		source: 'Hall, International Journal of Obesity, 2008',
		url: pubmed(17848938)
	},
	'energy-imbalance': {
		title: 'Quantification of the effect of energy imbalance on bodyweight',
		source: 'Hall et al., The Lancet, 2011',
		url: pubmed(21872751)
	},
	'protein-strength': {
		title:
			'A systematic review, meta-analysis and meta-regression of the effect of protein supplementation on resistance training-induced gains in muscle mass and strength in healthy adults',
		source: 'Morton et al., British Journal of Sports Medicine, 2018',
		url: pubmed(28698222)
	},
	'protein-muscle': {
		title:
			'Systematic review and meta-analysis of protein intake to support muscle mass and function in healthy adults',
		source: 'Nunes et al., Journal of Cachexia, Sarcopenia and Muscle, 2022',
		url: pubmed(35187864)
	},
	'caffeine-trial': {
		title:
			'Dose and timing effects of caffeine on subsequent sleep: a randomized clinical crossover trial',
		source: 'Gardiner et al., Sleep, 2025',
		url: pubmed(39377163)
	},
	'caffeine-review': {
		title: 'The effect of caffeine on subsequent sleep: a systematic review and meta-analysis',
		source: 'Gardiner et al., Sleep Medicine Reviews, 2023',
		url: pubmed(36870101)
	},
	'reference-ch': {
		title: 'Schweizer Referenzwerte für die Nährstoffzufuhr',
		source: 'BLV (FSVO), 2022',
		url: 'https://www.blv.admin.ch/de/naehrstoffzufuhr'
	},
	'reference-us': {
		title: 'Dietary Reference Intakes: summary tables',
		source: 'National Academies of Sciences, Engineering, and Medicine, 2019',
		url: 'https://www.ncbi.nlm.nih.gov/books/NBK545442/'
	},
	'reference-efsa': {
		title: 'Dietary Reference Values for nutrients: summary report',
		source: 'European Food Safety Authority, 2017',
		url: 'https://www.efsa.europa.eu/en/supporting/pub/e15121'
	},
	'omega-aha': {
		title:
			'Omega-6 fatty acids and risk for cardiovascular disease: a science advisory from the American Heart Association',
		source: 'Harris et al., Circulation, 2009',
		url: pubmed(19171857)
	},
	'omega-fao': {
		title: 'Fats and fatty acids in human nutrition: report of an expert consultation',
		source: 'FAO and WHO, 2010',
		url: 'https://www.fao.org/nutrition/requirements/dietary-fats/en/'
	},
	'omega-efsa': {
		title: 'Scientific Opinion on Dietary Reference Values for fats',
		source: 'EFSA Journal, 2010',
		url: 'https://www.efsa.europa.eu/en/efsajournal/pub/1461'
	},
	'omega-nordic': {
		title: 'Nordic Nutrition Recommendations 2023: fat and fatty acids',
		source: 'Nordic Council of Ministers, 2023',
		url: 'https://pub.norden.org/nord2023-003/fat-and-fatty-acids'
	},
	'inflammatory-index': {
		title:
			'Designing and developing a literature-derived, population-based dietary inflammatory index',
		source: 'Shivappa et al., Public Health Nutrition, 2014',
		url: pubmed(23941862)
	},
	'ultra-processed': {
		title: 'Ultra-processed foods: what they are and how to identify them',
		source: 'Monteiro et al., Public Health Nutrition, 2019',
		url: pubmed(30744710)
	},
	'diet-ch': {
		title: 'Swiss dietary recommendations for adults',
		source:
			'Federal Food Safety and Veterinary Office FSVO and Swiss Society for Nutrition SSN, 2024',
		url: 'https://www.blv.admin.ch/en/swiss-dietary-recommendations'
	},
	'diet-ch-de': {
		title: 'Schweizer Ernährungsempfehlungen für Erwachsene',
		source:
			'Bundesamt für Lebensmittelsicherheit und Veterinärwesen BLV und Schweizerische Gesellschaft für Ernährung SGE, 2024',
		url: 'https://www.blv.admin.ch/de/ernaehrung-erwachsene'
	},
	thermogenesis: {
		title: 'Diet induced thermogenesis',
		source: 'Westerterp, Nutrition & Metabolism, 2004',
		url: pubmed(15507147)
	}
} satisfies Record<string, Study>;

export type StudyId = keyof typeof studies;
