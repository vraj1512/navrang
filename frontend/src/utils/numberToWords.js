// Convert number to Indian currency words
export const numberToWords = (num) => {
  if (num === 0) return 'Zero';
  
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];
  
  const tens = [
    '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'
  ];
  
  const convertHundreds = (n) => {
    let result = '';
    
    if (n > 99) {
      result += ones[Math.floor(n / 100)] + ' Hundred ';
      n %= 100;
    }
    
    if (n > 19) {
      result += tens[Math.floor(n / 10)] + ' ';
      n %= 10;
    }
    
    if (n > 0) {
      result += ones[n] + ' ';
    }
    
    return result;
  };
  
  if (num < 0) return 'Minus ' + numberToWords(-num);
  
  let result = '';
  let crore = Math.floor(num / 10000000);
  num %= 10000000;
  
  let lakh = Math.floor(num / 100000);
  num %= 100000;
  
  let thousand = Math.floor(num / 1000);
  num %= 1000;
  
  let hundred = num;
  
  if (crore > 0) {
    result += convertHundreds(crore) + 'Crore ';
  }
  
  if (lakh > 0) {
    result += convertHundreds(lakh) + 'Lakh ';
  }
  
  if (thousand > 0) {
    result += convertHundreds(thousand) + 'Thousand ';
  }
  
  if (hundred > 0) {
    result += convertHundreds(hundred);
  }
  
  return result.trim();
};

export const formatCurrency = (amount, showWords = true) => {
  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(amount);
  
  if (!showWords) return formatted;
  
  const words = numberToWords(amount);
  return {
    formatted,
    words: `${words} Rupees Only`
  };
};