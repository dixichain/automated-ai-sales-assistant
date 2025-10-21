// Extract values from getQuote node
const quoteNumber = $input.first().json.number || 'unknown_number';
const documentDate = $input.first().json.documentDate || 'unknown_date';

return items.map(item => {
  if (item.binary && item.binary.data) {
    // Rename the file using quoteNumber and documentDate
    item.binary.data.fileName = `${quoteNumber}_${documentDate}.pdf`;
    item.binary.data.mimeType = 'application/pdf';
  }
  return item;
});
