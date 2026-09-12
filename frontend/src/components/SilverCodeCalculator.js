import React, { useState } from 'react';
import { Card, Input, Button, Space, Typography, message, Divider } from 'antd';
import { CopyOutlined, CalculatorOutlined } from '@ant-design/icons';
import axios from 'axios';

const { Title, Text } = Typography;

const SilverCodeCalculator = () => {
  const [melting, setMelting] = useState('');
  const [touch, setTouch] = useState('');
  const [encodedCode, setEncodedCode] = useState('');
  
  const [decodeInput, setDecodeInput] = useState('');
  const [decodedMelting, setDecodedMelting] = useState(null);
  const [decodedTouch, setDecodedTouch] = useState(null);

  const handleEncode = async () => {
    if (!melting || !touch) {
      message.error('Please enter both melting and touch values');
      return;
    }

    try {
      const response = await axios.post('/api/stock/silver-code/encode', {
        melting: parseFloat(melting),
        touch: parseFloat(touch)
      });
      setEncodedCode(response.data.code);
      message.success('Code generated successfully');
    } catch (error) {
      message.error(error.response?.data?.detail || 'Failed to generate code');
    }
  };

  const handleDecode = async () => {
    if (!decodeInput) {
      message.error('Please enter a code to decode');
      return;
    }

    try {
      const response = await axios.post('/api/stock/silver-code/decode', {
        code: decodeInput.toUpperCase()
      });
      setDecodedMelting(response.data.melting);
      setDecodedTouch(response.data.touch);
      message.success('Code decoded successfully');
    } catch (error) {
      message.error(error.response?.data?.detail || 'Failed to decode code');
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    message.success('Copied to clipboard');
  };

  return (
    <Card 
      title={
        <Space>
          <CalculatorOutlined />
          <span>Silver Tag Code Calculator</span>
        </Space>
      }
      style={{ marginBottom: 16, maxWidth: 800 }}
    >
      <Space direction="vertical" style={{ width: '100%' }} size="large">
        {/* Encode Section */}
        <div>
          <Title level={5}>Encode (Melting + Touch → Code)</Title>
          <Space wrap>
            <Input
              placeholder="Melting (e.g., 60)"
              type="number"
              value={melting}
              onChange={(e) => setMelting(e.target.value)}
              style={{ width: 150 }}
              addonAfter="%"
            />
            <Input
              placeholder="Touch (e.g., 70)"
              type="number"
              value={touch}
              onChange={(e) => setTouch(e.target.value)}
              style={{ width: 150 }}
              addonAfter="%"
            />
            <Button type="primary" onClick={handleEncode}>
              Generate Code
            </Button>
          </Space>
          {encodedCode && (
            <div style={{ marginTop: 12, padding: 12, background: '#f0f2f5', borderRadius: 4 }}>
              <Space>
                <Text strong style={{ fontSize: 16 }}>Code:</Text>
                <Text style={{ fontSize: 18, fontFamily: 'monospace', color: '#1890ff' }}>
                  {encodedCode}
                </Text>
                <Button 
                  size="small" 
                  icon={<CopyOutlined />} 
                  onClick={() => copyToClipboard(encodedCode)}
                >
                  Copy
                </Button>
              </Space>
            </div>
          )}
        </div>

        <Divider />

        {/* Decode Section */}
        <div>
          <Title level={5}>Decode (Code → Melting + Touch)</Title>
          <Space wrap>
            <Input
              placeholder="Code (e.g., A70)"
              value={decodeInput}
              onChange={(e) => setDecodeInput(e.target.value.toUpperCase())}
              style={{ width: 150, fontFamily: 'monospace' }}
              maxLength={10}
            />
            <Button type="primary" onClick={handleDecode}>
              Decode
            </Button>
          </Space>
          {decodedMelting !== null && decodedTouch !== null && (
            <div style={{ marginTop: 12, padding: 12, background: '#f0f2f5', borderRadius: 4 }}>
              <Space size="large">
                <div>
                  <Text strong>Melting: </Text>
                  <Text style={{ fontSize: 16, color: '#52c41a' }}>{decodedMelting}%</Text>
                </div>
                <div>
                  <Text strong>Touch: </Text>
                  <Text style={{ fontSize: 16, color: '#52c41a' }}>{decodedTouch}%</Text>
                </div>
              </Space>
            </div>
          )}
        </div>

        <Divider />

        {/* Reference Table */}
        <div>
          <Title level={5}>Melting Reference Table</Title>
          <div style={{ 
            display: 'grid', 
            gridTemplateColumns: 'repeat(auto-fill, minmax(80px, 1fr))', 
            gap: 8,
            padding: 12,
            background: '#fafafa',
            borderRadius: 4
          }}>
            <Text><strong>A</strong> = 60%</Text>
            <Text><strong>B</strong> = 65%</Text>
            <Text><strong>C</strong> = 70%</Text>
            <Text><strong>D</strong> = 75%</Text>
            <Text><strong>E</strong> = 80%</Text>
            <Text><strong>F</strong> = 85%</Text>
            <Text><strong>G</strong> = 90%</Text>
            <Text><strong>H</strong> = 95%</Text>
            <Text><strong>I</strong> = 100%</Text>
          </div>
          <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
            Example: A70 = Melting 60%, Touch 70%
          </Text>
        </div>
      </Space>
    </Card>
  );
};

export default SilverCodeCalculator;
